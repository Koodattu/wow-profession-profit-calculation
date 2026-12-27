import type { RegionSales } from "./sales";
import { median, type MarketAnalytics } from "./market-analytics";
import { AUCTION_CUT } from "./profit-policy";
import { serverHourOfWeek } from "./server-time";

/** Weekly habits need whole weeks, and prices of two months ago follow another pattern. */
const WINDOW_DAYS = 28;
export const MIN_DAYS = 7;
const HOURS = 24;
const MIN_RETURN = 0.03;
const MIN_CONFIDENCE = 0.45;

export interface TimeFlip {
  itemId: number;
  /** Server hours, 0 to 23. */
  buyHour: number;
  sellHour: number;
  /** Usual prices at those hours over the last week. */
  buyPrice: number;
  sellPrice: number;
  profitPerUnit: number;
  units: number;
  profit: number;
  /** Median return after the cut on days that did not help to choose the hours. */
  roi: number;
  wins: number;
  days: number;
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
  const roi = median(returns);
  if (returns.length < MIN_DAYS - 1 || roi < MIN_RETURN || confidentRate(wins, returns.length) < MIN_CONFIDENCE) return null;

  const [buyHour, sellHour] = extremes(profile);
  const usualAt = (hour: number) => median(Array.from({ length: Math.min(7, days) }, (_, back) => prices[(days - 1 - back) * HOURS + hour]!));
  const buyPrice = Math.round(usualAt(buyHour));
  const sellPrice = Math.round(usualAt(sellHour));
  const profitPerUnit = Math.floor(sellPrice * (1 - AUCTION_CUT)) - buyPrice;
  if (!(profitPerUnit > 0)) return null;
  return { buyHour, sellHour, buyPrice, sellPrice, profitPerUnit, roi, wins, days: returns.length, profile: profile.map((value) => Math.exp(value) - 1) };
}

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
    // The same share of a day's sales as for other flips: more would move the price.
    const units = Math.max(1, Math.floor(Math.min(stats.quantity, sales.items.get(itemId)?.soldPerDay ?? stats.movedPerDay ?? 0) * 0.1));
    const profile: number[] = [];
    flip.profile.forEach((value, hour) => { profile[serverHour(hour)] = value; });
    result.flips.push({ ...flip, itemId, units, profit: units * flip.profitPerUnit, profile, buyHour: serverHour(flip.buyHour), sellHour: serverHour(flip.sellHour) });
  }
  result.flips.sort((a, b) => b.profit - a.profit);
  return result;
}
