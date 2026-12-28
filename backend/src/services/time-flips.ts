import { inArray } from "drizzle-orm";
import { db } from "../db";
import { items } from "../db/schema";
import type { RegionSales } from "./sales";
import { median, type ItemStats, type MarketAnalytics } from "./market-analytics";
import { AHEAD, forecastPrices, SLOT_HOURS, slotPrices, WEEK, weeklyRhythm, type ForecastRecord, type PriceForecast, type PriceSeries } from "./price-forecast";
import { AUCTION_CUT } from "./profit-policy";
import { serverHourOfWeek } from "./server-time";

/** Weekly habits need whole weeks, and prices of two months ago follow another pattern. */
const WINDOW_DAYS = 28;
export const MIN_DAYS = 7;
const HOURS = 24;
const MIN_RETURN = 0.03;
/**
 * Tried on 15 later weeks of retail prices, flips above this made a profit on 56% of days, and an item picked at random on 14%.
 * The bound itself was close to the share of days that followed.
 */
const MIN_CONFIDENCE = 0.5;
/** Share of a price gap that was still there in those later weeks. The best-looking hours are partly luck. */
const GAP_KEPT = 0.5;

export interface TimeFlip {
  itemId: number;
  /** Server hours, 0 to 23. */
  buyHour: number;
  sellHour: number;
  /** Usual price at the first hour over the last week, and what to expect at the second. */
  buyPrice: number;
  sellPrice: number;
  profitPerUnit: number;
  units: number;
  profit: number;
  /** Profit against the gold put in. */
  roi: number;
  /** Share of days that should make a profit. */
  chance: number;
  /** Price in each server hour against the surrounding day, as fractions. */
  profile: number[];
}

/** Lowest share of successes the record supports, so 5 of 7 does not count as much as 20 of 28. */
function confidentRate(wins: number, cases: number): number {
  const z = 1.64;
  const rate = wins / cases;
  return (rate + z * z / (2 * cases) - z * Math.sqrt((rate * (1 - rate) + z * z / (4 * cases)) / cases)) / (1 + z * z / cases);
}

/** Each hour's price against the 24 hours around it, as logarithms. */
function deviations(prices: Float64Array): Float64Array {
  const sums = new Float64Array(prices.length + 1);
  const counts = new Int32Array(prices.length + 1);
  prices.forEach((price, i) => {
    const known = price > 0;
    sums[i + 1] = sums[i]! + (known ? Math.log(price) : 0);
    counts[i + 1] = counts[i]! + Number(known);
  });
  return prices.map((price, i) => {
    const from = i - HOURS / 2;
    const to = i + HOURS / 2;
    if (from < 0 || to > prices.length) return NaN;
    const count = counts[to]! - counts[from]!;
    return count < HOURS / 2 ? NaN : Math.log(price) - (sums[to]! - sums[from]!) / count;
  });
}

type PickDay = (day: number) => boolean;
const odd: PickDay = (day) => day % 2 === 1;
const even: PickDay = (day) => day % 2 === 0;

/** Finds the best pair of hours on some days and tries it on the others. Hours are UTC. */
export function testHours(hourly: ArrayLike<number>): Omit<TimeFlip, "itemId" | "units" | "profit"> | null {
  const days = hourly.length / HOURS;
  // One hour without cheap stock is not a price anybody can plan for.
  const prices = Float64Array.from(hourly, (_, i) => median([hourly[i - 1] ?? NaN, hourly[i]!, hourly[i + 1] ?? NaN]));
  const relative = deviations(prices);
  const profileOf = (pick: PickDay) => Array.from({ length: HOURS }, (_, hour) => {
    const values: number[] = [];
    for (let day = 0; day < days; day++) if (pick(day)) values.push(relative[day * HOURS + hour]!);
    return median(values);
  });
  const extremes = (profile: number[]) => [profile.indexOf(Math.min(...profile)), profile.indexOf(Math.max(...profile))] as const;
  const trades = (buy: number, sell: number, pick: PickDay) => {
    const returns: number[] = [];
    for (let day = 0; day < days; day++) {
      if (!pick(day)) continue;
      const bought = prices[day * HOURS + buy]!;
      const sold = prices[day * HOURS + buy + (sell - buy + HOURS) % HOURS] ?? NaN;
      if (bought > 0 && sold > 0) returns.push(sold * (1 - AUCTION_CUT) / bought - 1);
    }
    return returns;
  };

  const [oddProfile, evenProfile, profile] = [profileOf(odd), profileOf(even), profileOf(() => true)];
  if ([...oddProfile, ...evenProfile].some(Number.isNaN)) return null;
  const returns = [...trades(...extremes(oddProfile), even), ...trades(...extremes(evenProfile), odd)];
  const wins = returns.filter((value) => value > 0).length;
  if (returns.length < MIN_DAYS - 1 || median(returns) < MIN_RETURN) return null;
  const chance = confidentRate(wins, returns.length);
  if (chance < MIN_CONFIDENCE) return null;

  const [buyHour, sellHour] = extremes(profile);
  const usualAt = (hour: number) => median(Array.from({ length: Math.min(7, days) }, (_, back) => prices[(days - 1 - back) * HOURS + hour]!));
  const buyPrice = Math.round(usualAt(buyHour));
  const sellPrice = Math.round(buyPrice * (usualAt(sellHour) / buyPrice) ** GAP_KEPT);
  const profitPerUnit = Math.floor(sellPrice * (1 - AUCTION_CUT)) - buyPrice;
  if (!(profitPerUnit > 0)) return null;
  return { buyHour, sellHour, buyPrice, sellPrice, profitPerUnit, roi: profitPerUnit / buyPrice, chance, profile: profile.map((value) => Math.exp(value) - 1) };
}

/** The same share of a day's sales as for other flips: more would move the price. */
const tradableUnits = (stats: ItemStats, sales: RegionSales) =>
  Math.max(1, Math.floor(Math.min(stats.quantity, sales.items.get(stats.itemId)?.soldPerDay ?? stats.movedPerDay ?? 0) * 0.1));

export interface TimeFlips {
  /** Complete days of hourly prices, at most 28. */
  days: number;
  flips: TimeFlip[];
}

const cache = new WeakMap<MarketAnalytics, TimeFlips>();

/** Commodities that are reliably cheaper at one hour of the day than at another. */
export function findTimeFlips(analytics: MarketAnalytics, sales: RegionSales): TimeFlips {
  const known = cache.get(analytics);
  if (known) return known;
  const today = analytics.days.at(-1)!;
  const complete = new Map(analytics.commodityDays.filter((day) => day.day < today).map((day) => [day.day, day]));
  const window = analytics.days.slice(-WINDOW_DAYS - 1, -1);
  const span = window.slice(Math.max(0, window.findIndex((day) => complete.has(day))));
  const days = window.some((day) => complete.has(day)) ? span.length : 0;
  const result: TimeFlips = { days, flips: [] };
  cache.set(analytics, result);
  if (days < MIN_DAYS) return result;

  const series = new Map<number, Float32Array>();
  span.forEach((name, index) => {
    const day = complete.get(name);
    day?.hourlyIds.forEach((itemId, row) => {
      if (!analytics.stats.get(itemId)?.steady) return;
      let hours = series.get(itemId);
      if (!hours) series.set(itemId, hours = new Float32Array(days * HOURS).fill(NaN));
      hours.set(day.hourlyPrice.subarray(row * HOURS, (row + 1) * HOURS), index * HOURS);
    });
  });
  const midnight = Date.parse(`${today}T00:00:00Z`);
  const serverHour = (hour: number) => serverHourOfWeek(new Date(midnight + hour * 3_600_000)) % HOURS;
  for (const [itemId, hourly] of series) {
    const flip = testHours(hourly);
    if (!flip) continue;
    const stats = analytics.stats.get(itemId)!;
    const units = tradableUnits(stats, sales);
    const profile: number[] = [];
    flip.profile.forEach((value, hour) => { profile[serverHour(hour)] = value; });
    result.flips.push({ ...flip, itemId, units, profit: units * flip.profitPerUnit, profile, buyHour: serverHour(flip.buyHour), sellHour: serverHour(flip.sellHour) });
  }
  result.flips.sort((a, b) => b.profit - a.profit);
  return result;
}

// ─── Buy now, sell when the price should be highest ─────────────────

/** Hourly prices older than this may be gone. */
const FORECAST_DAYS = 35;
/** With less, forecasts of past retail prices were no better than a coin toss. */
const FORECAST_MIN_DAYS = 21;
/** Below this, later weeks of retail prices were as likely to bring a loss as a profit. */
const MIN_FORECAST_RETURN = 0.1;
const HOUR_MS = 3_600_000;
const EVENING = 18;

/**
 * When somebody has time to sell, by weekday counted from Monday and hour in server time.
 * Selling within a day is left out: on later weeks of retail prices it lost money more often than not.
 */
const SELL_WINDOWS = {
  any: () => true,
  weekend: (weekday: number) => weekday >= 5,
  // The weekly reset is on Wednesday morning, so most groups raid on these evenings.
  reset: (weekday: number, hour: number) => (weekday === 2 || weekday === 3) && hour >= EVENING,
} satisfies Record<string, (weekday: number, hour: number) => boolean>;
export type SellWindow = keyof typeof SELL_WINDOWS;
export const isSellWindow = (value: string): value is SellWindow => Object.hasOwn(SELL_WINDOWS, value);

export interface PriceMove {
  itemId: number;
  buyPrice: number;
  /** Expected lowest price at the time to sell. */
  sellPrice: number;
  sellAt: string;
  profitPerUnit: number;
  units: number;
  profit: number;
  roi: number;
  /** Share of similar forecasts that ended in a profit. Null when there were too few. */
  chance: number | null;
  /** Expected change every six hours from now until a week from now, as fractions. */
  path: number[];
}

interface MarketForecast {
  days: number;
  series: PriceSeries[];
  firstSlot: number;
  /** Start of the newest slot. */
  from: number;
  forecasts: PriceForecast[];
  record: ForecastRecord[];
}

const forecastCache = new WeakMap<MarketAnalytics, Promise<MarketForecast>>();

async function buildForecast(analytics: MarketAnalytics): Promise<MarketForecast> {
  const newest = Math.floor(analytics.observedAt.getTime() / HOUR_MS) * HOUR_MS;
  const hourOfWeek = serverHourOfWeek(new Date(newest));
  const from = newest - (hourOfWeek % SLOT_HOURS) * HOUR_MS;
  const summaries = analytics.commodityDays.filter((day) => day.hourlyPrice.length > 0).slice(-FORECAST_DAYS - 1);
  const oldest = summaries.length ? Date.parse(`${summaries[0]!.day}T00:00:00Z`) : from;
  const slots = Math.min(FORECAST_DAYS * HOURS / SLOT_HOURS, Math.floor((from - oldest) / HOUR_MS / SLOT_HOURS) + 1);
  const days = Math.floor(slots * SLOT_HOURS / HOURS);
  const firstSlot = (((Math.floor(hourOfWeek / SLOT_HOURS) - slots + 1) % WEEK) + WEEK) % WEEK;
  const start = from - (slots - 1) * SLOT_HOURS * HOUR_MS;
  const hourly = new Map<number, Float32Array>();
  for (const summary of summaries) {
    const offset = (Date.parse(`${summary.day}T00:00:00Z`) - start) / HOUR_MS;
    summary.hourlyIds.forEach((itemId, row) => {
      if (!analytics.stats.get(itemId)?.steady) return;
      let prices = hourly.get(itemId);
      if (!prices) hourly.set(itemId, prices = new Float32Array(slots * SLOT_HOURS).fill(NaN));
      for (let hour = 0; hour < HOURS; hour++) if (offset + hour >= 0 && offset + hour < prices.length) prices[offset + hour] = summary.hourlyPrice[row * HOURS + hour]!;
    });
  }
  const kinds = hourly.size ? await db.select({ id: items.id, category: items.itemClass, subcategory: items.itemSubclass }).from(items).where(inArray(items.id, [...hourly.keys()])) : [];
  const group = new Map(kinds.map(({ id, category, subcategory }) => [id, `${category}/${subcategory}`]));
  const series = [...hourly].map(([itemId, prices]) => ({ itemId, prices: slotPrices(prices), group: group.get(itemId) ?? "" }));
  return { days, series, firstSlot, from, ...(days < FORECAST_MIN_DAYS ? { forecasts: [], record: [] } : forecastPrices(series, firstSlot)) };
}

function marketForecast(analytics: MarketAnalytics): Promise<MarketForecast> {
  let forecast = forecastCache.get(analytics);
  if (!forecast) {
    forecastCache.set(analytics, forecast = buildForecast(analytics));
    forecast.catch(() => forecastCache.delete(analytics));
  }
  return forecast;
}

/** Commodities that should be worth more within a week, and when. */
export async function findPriceMoves(analytics: MarketAnalytics, sales: RegionSales, sell: SellWindow): Promise<{ days: number; moves: PriceMove[] }> {
  const { days, from, series, forecasts, record } = await marketForecast(analytics);
  const last = new Map(series.map(({ itemId, prices }) => [itemId, prices.at(-1)!]));
  const times = AHEAD.map((slots) => {
    const at = new Date(from + slots * SLOT_HOURS * HOUR_MS);
    const hourOfWeek = serverHourOfWeek(at);
    return { at, allowed: SELL_WINDOWS[sell](Math.floor(hourOfWeek / HOURS), hourOfWeek % HOURS) };
  });
  const moves = forecasts.flatMap(({ itemId, changes }): PriceMove[] => {
    const best = changes.reduce((chosen, change, i) => (times[i]!.allowed && (chosen < 0 || change > changes[chosen]!) ? i : chosen), -1);
    if (best < 0) return [];
    const stats = analytics.stats.get(itemId)!;
    // One cheap unit is not a price for a whole purchase.
    const buyPrice = Math.max(stats.price, stats.priceP10 ?? 0);
    const sellPrice = Math.round(Math.exp(last.get(itemId)! + changes[best]!));
    const profitPerUnit = Math.floor(sellPrice * (1 - AUCTION_CUT)) - buyPrice;
    const roi = profitPerUnit / buyPrice;
    if (!(roi >= MIN_FORECAST_RETURN)) return [];
    const units = tradableUnits(stats, sales);
    return [{ itemId, buyPrice, sellPrice, sellAt: times[best]!.at.toISOString(), profitPerUnit, units, profit: units * profitPerUnit, roi,
      chance: record.find((band) => roi >= band.from && roi < band.to)?.rate ?? null, path: [0, ...changes.map(Math.expm1)] }];
  });
  return { days, moves: moves.sort((a, b) => b.profit * (b.chance ?? 0.5) - a.profit * (a.chance ?? 0.5)) };
}

/** How the prices of a kind of item change through the week: 56 slots of three hours from Monday 00:00 server time. */
export async function weekRhythm(analytics: MarketAnalytics, category?: string, subcategory?: string): Promise<(number | null)[] | null> {
  const { days, series, firstSlot } = await marketForecast(analytics);
  const chosen = category ? series.filter(({ group }) => subcategory ? group === `${category}/${subcategory}` : group.startsWith(`${category}/`)) : series;
  if (days < 2 * 7 || chosen.length < 3) return null;
  return weeklyRhythm(chosen, firstSlot).map((value) => (Number.isNaN(value) ? null : value));
}
