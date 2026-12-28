import { catalogItem } from "./item-catalog";
import { median, unitsBought, unitsMoved, type ItemStats, type MarketAnalytics } from "./market-analytics";
import { AUCTION_CUT } from "./profit-policy";
import { serverHourOfWeek, weekdayOf } from "./server-time";

export const SECTORS = [
  { id: "herbs", name: "Herbs", classId: 7, subclasses: [9] },
  { id: "metal", name: "Ore & bars", classId: 7, subclasses: [7] },
  { id: "cloth", name: "Cloth", classId: 7, subclasses: [5] },
  { id: "leather", name: "Leather", classId: 7, subclasses: [6] },
  { id: "enchanting", name: "Enchanting", classId: 7, subclasses: [12] },
  { id: "jewelcrafting", name: "Gem materials", classId: 7, subclasses: [4] },
  { id: "inscription", name: "Pigments & inks", classId: 7, subclasses: [16] },
  { id: "parts", name: "Parts", classId: 7, subclasses: [1, 18, 19] },
  { id: "cooking", name: "Meat & fish", classId: 7, subclasses: [8] },
  { id: "potions", name: "Potions & flasks", classId: 0, subclasses: [1, 2, 3] },
  { id: "food", name: "Food", classId: 0, subclasses: [5] },
  { id: "enchants", name: "Enchants & kits", classId: 8, subclasses: null },
  { id: "gems", name: "Cut gems", classId: 3, subclasses: null },
] as const;
export type SectorId = (typeof SECTORS)[number]["id"];

const BASKET_SIZE = 40;
const DAYS_PER_WEEK = 7;

export function isSectorId(value: string): value is SectorId {
  return SECTORS.some((sector) => sector.id === value);
}

/** Current-expansion commodities of a sector, most traded first. */
function basket(analytics: MarketAnalytics, sectorId: SectorId): ItemStats[] {
  const sector = SECTORS.find((entry) => entry.id === sectorId)!;
  const members: ItemStats[] = [];
  for (const itemId of analytics.expansionItems) {
    const stats = analytics.stats.get(itemId);
    const item = catalogItem(itemId);
    if (stats?.market !== "commodity" || !stats.steady || item?.classId !== sector.classId) continue;
    if (sector.subclasses && !(sector.subclasses as readonly number[]).includes(item.subclassId)) continue;
    members.push(stats);
  }
  return members.sort((a, b) => b.turnover! - a.turnover!).slice(0, BASKET_SIZE);
}

export interface SectorSummary {
  id: SectorId;
  name: string;
  items: number;
  turnover: number;
  change1d: number | null;
  change7d: number | null;
  change30d: number | null;
  /** 30 daily values, 100 at the first. */
  spark: (number | null)[];
}

function weightedChange(members: ItemStats[], key: "change1d" | "change7d" | "change30d"): number | null {
  let sum = 0;
  let weight = 0;
  for (const item of members) {
    const change = item[key];
    if (change === null) continue;
    // Log changes keep one item that tripled from hiding ten that fell.
    sum += Math.log(1 + change) * item.turnover!;
    weight += item.turnover!;
  }
  return weight > 0 ? Math.exp(sum / weight) - 1 : null;
}

export function summarizeSectors(analytics: MarketAnalytics): SectorSummary[] {
  return SECTORS.flatMap((sector) => {
    const members = basket(analytics, sector.id);
    if (members.length < 3) return [];
    // Carry each item's own level forward so a missing day is not a move.
    const levels = members.map((item) => {
      let previous = item.spark.find((value) => value !== null) ?? null;
      return item.spark.map((value) => (previous = value ?? previous));
    });
    const spark = levels[0]!.map((_, day) => {
      let sum = 0;
      let weight = 0;
      levels.forEach((level, index) => {
        if (level[0] == null || level[day] == null) return;
        sum += Math.log(level[day] / level[0]) * members[index]!.turnover!;
        weight += members[index]!.turnover!;
      });
      return weight > 0 ? Math.round(Math.exp(sum / weight) * 1_000) / 10 : null;
    });
    return [{
      id: sector.id, name: sector.name, items: members.length, turnover: members.reduce((sum, item) => sum + item.turnover!, 0),
      change1d: weightedChange(members, "change1d"), change7d: weightedChange(members, "change7d"), change30d: weightedChange(members, "change30d"), spark,
    }];
  });
}

export interface WeekdayEffect {
  /** Difference from the surrounding week, as a fraction. */
  value: number;
  /** The first and the second half of the window point the same way. */
  consistent: boolean;
}

/**
 * Average of each weekday against its own centred week. A pattern that flips
 * between the two halves of the window is noise, so every day carries that check.
 */
export function weekdayEffects(series: ArrayLike<number>, days: string[]): (WeekdayEffect | null)[] {
  const relative: Array<{ weekday: number; value: number }> = [];
  for (let i = 3; i < series.length - 3; i++) {
    let sum = 0;
    for (let j = i - 3; j <= i + 3; j++) sum += Math.log(series[j]!);
    if (Number.isFinite(sum)) relative.push({ weekday: weekdayOf(days[i]!), value: Math.log(series[i]!) - sum / DAYS_PER_WEEK });
  }
  const middle = relative.length >> 1;
  return Array.from({ length: DAYS_PER_WEEK }, (_, weekday) => {
    const pick = (rows: typeof relative) => rows.filter((row) => row.weekday === weekday).map((row) => row.value);
    const first = pick(relative.slice(0, middle));
    const second = pick(relative.slice(middle));
    if (first.length < 3 || second.length < 3) return null;
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    return { value: Math.exp(mean([...first, ...second])) - 1, consistent: mean(first) * mean(second) > 0 };
  });
}

/** Geometric price index and total traded value per day for a set of items. */
function dailyTotals(analytics: MarketAnalytics, members: ItemStats[]) {
  // Today is incomplete.
  const days = analytics.days.slice(0, -1);
  const price = new Float64Array(days.length).fill(NaN);
  const traded = new Float64Array(days.length).fill(NaN);
  const priced = members.filter((item) => analytics.daily.get(item.itemId)!.subarray(-61, -1).every((value) => !Number.isNaN(value)));
  for (let day = 0; day < days.length; day++) {
    let sum = 0;
    for (const item of priced) sum += Math.log(analytics.daily.get(item.itemId)![day]!);
    if (priced.length > 0) price[day] = Math.exp(sum / priced.length);
  }
  const typical = new Map(members.map((item) => [item.itemId, item.typical!]));
  const index = new Map(days.map((day, i) => [day, i]));
  for (const summary of analytics.commodityDays) {
    const day = index.get(summary.day);
    if (day === undefined) continue;
    let sum = 0;
    let known = 0;
    summary.hourlyIds.forEach((itemId, row) => {
      const value = typical.get(itemId);
      if (value === undefined) return;
      const units = unitsMoved(summary.hourlyQuantity.subarray(row * 24, (row + 1) * 24));
      if (Number.isNaN(units)) return;
      sum += units * value;
      known++;
    });
    // A day where most items are missing would look like a crash.
    if (known >= members.length / 2) traded[day] = sum;
  }
  return { days, price, traded };
}

/** 168 hours, Monday 00:00 server time first: gold moved per hour against the average hour, as fractions. */
function hourlyActivity(analytics: MarketAnalytics, members: ItemStats[]): (number | null)[] | null {
  const typical = new Map(members.map((item) => [item.itemId, item.typical!]));
  const totals = new Float64Array(DAYS_PER_WEEK * 24);
  const hours = new Int32Array(DAYS_PER_WEEK * 24);
  let previousDay = NaN;
  let lastQuantity = new Map<number, number>();
  for (const summary of analytics.commodityDays) {
    const start = Date.parse(`${summary.day}T00:00:00Z`);
    if (start - previousDay !== 86_400_000) lastQuantity = new Map();
    previousDay = start;
    const moved = new Float64Array(24);
    const known = new Int32Array(24);
    const next = new Map<number, number>();
    summary.hourlyIds.forEach((itemId, row) => {
      const price = typical.get(itemId);
      if (price === undefined) return;
      const quantities = [lastQuantity.get(itemId) ?? NaN, ...summary.hourlyQuantity.subarray(row * 24, (row + 1) * 24)];
      unitsBought(quantities).forEach((units, hour) => {
        if (Number.isNaN(units)) return;
        moved[hour]! += units * price;
        known[hour]!++;
      });
      next.set(itemId, quantities.at(-1)!);
    });
    lastQuantity = next;
    for (let hour = 0; hour < 24; hour++) {
      if (known[hour]! < members.length / 2) continue;
      // The drop seen at 13:00 happened between 12:00 and 13:00.
      const slot = serverHourOfWeek(new Date(start + (hour - 1) * 3_600_000));
      totals[slot]! += moved[hour]!;
      hours[slot]!++;
    }
  }
  const averages = Array.from(totals, (total, slot) => (hours[slot]! >= 4 ? total / hours[slot]! : null));
  const known = averages.filter((value) => value !== null);
  if (known.length < 84) return null;
  const mean = known.reduce((sum, value) => sum + value, 0) / known.length;
  return averages.map((value) => (value === null || mean === 0 ? null : value / mean - 1));
}

export interface SectorRhythm {
  id: SectorId | "all";
  name: string;
  /** Gold moved per day of the week. */
  traded: (WeekdayEffect | null)[];
  price: (WeekdayEffect | null)[];
}

const rhythmCache = new WeakMap<MarketAnalytics, Map<string, unknown>>();
function cached<T>(analytics: MarketAnalytics, key: string, compute: () => T): T {
  const entries = rhythmCache.get(analytics) ?? new Map<string, unknown>();
  rhythmCache.set(analytics, entries);
  if (!entries.has(key)) entries.set(key, compute());
  return entries.get(key) as T;
}

const members = (analytics: MarketAnalytics, id: SectorId | "all") =>
  id === "all" ? SECTORS.flatMap((sector) => basket(analytics, sector.id)) : basket(analytics, id);

export function weekdayTable(analytics: MarketAnalytics): SectorRhythm[] {
  return cached(analytics, "weekdays", () => [{ id: "all" as const, name: "All markets" }, ...SECTORS].flatMap(({ id, name }) => {
    const items = members(analytics, id);
    if (items.length < 3) return [];
    const totals = dailyTotals(analytics, items);
    return [{ id, name, traded: weekdayEffects(totals.traded, totals.days), price: weekdayEffects(totals.price, totals.days) }];
  }));
}

export function activityHours(analytics: MarketAnalytics, id: SectorId | "all"): (number | null)[] | null {
  return cached(analytics, `hours:${id}`, () => hourlyActivity(analytics, members(analytics, id)));
}

export interface TrackRecord {
  /** Price against the usual price, as fractions. */
  from: number;
  to: number;
  cases: number;
  /** Dips: share that could be resold at a profit after the cut within a week. Spikes: share that was cheaper a week later. */
  rate: number;
  /** The same rate on days when the price was normal. */
  normalRate: number;
}

const DIP_BANDS = [[-1, -0.35], [-0.35, -0.2], [-0.2, -0.05]] as const;
const SPIKE_BANDS = [[0.1, 0.2], [0.2, 0.5], [0.5, 20]] as const;

/** What happened within a week of earlier dips and spikes among traded current-expansion commodities. */
export function priceReversion(analytics: MarketAnalytics): { dips: TrackRecord[]; spikes: TrackRecord[] } {
  return cached(analytics, "reversion", () => {
    const bands = [...DIP_BANDS, ...SPIKE_BANDS].map(([from, to]) => ({ from, to, cases: 0, hits: 0 }));
    const normal = { cases: 0, resold: 0, cheaper: 0 };
    for (const itemId of analytics.expansionItems) {
      const stats = analytics.stats.get(itemId);
      if (stats?.market !== "commodity" || !stats.steady) continue;
      const daily = analytics.daily.get(itemId)!;
      const lastCase = bands.map(() => -DAYS_PER_WEEK);
      for (let day = 14; day < daily.length - 1 - DAYS_PER_WEEK; day++) {
        const typical = median(daily.subarray(day - 14, day));
        const later = daily.subarray(day + 1, day + 1 + DAYS_PER_WEEK).filter((value) => !Number.isNaN(value));
        if (Number.isNaN(typical) || Number.isNaN(daily[day]!) || later.length < 5) continue;
        const deviation = daily[day]! / typical - 1;
        const resold = Math.max(...later) * (1 - AUCTION_CUT) > daily[day]!;
        const cheaper = later.at(-1)! < daily[day]!;
        if (Math.abs(deviation) < 0.05) {
          normal.cases++;
          if (resold) normal.resold++;
          if (cheaper) normal.cheaper++;
          continue;
        }
        const band = bands.findIndex(({ from, to }) => deviation >= from && deviation < to);
        // The same dip lasts several days. Count it once a week.
        if (band < 0 || day - lastCase[band]! < DAYS_PER_WEEK) continue;
        lastCase[band] = day;
        bands[band]!.cases++;
        if (deviation < 0 ? resold : cheaper) bands[band]!.hits++;
      }
    }
    const records = bands.map(({ from, to, cases, hits }) => ({ from, to, cases, rate: cases ? hits / cases : 0,
      normalRate: normal.cases ? (from < 0 ? normal.resold : normal.cheaper) / normal.cases : 0 }));
    return { dips: records.slice(0, DIP_BANDS.length), spikes: records.slice(DIP_BANDS.length) };
  });
}

/** The record of earlier prices this far from usual, when there are enough of them. */
export function reversionRate(analytics: MarketAnalytics, deviation: number): TrackRecord | null {
  const { dips, spikes } = priceReversion(analytics);
  const band = [...dips, ...spikes].find(({ from, to }) => deviation >= from && deviation < to);
  return band && band.cases >= 30 ? band : null;
}

export interface Dip {
  itemId: number;
  /** Price that covers the cheapest tenth of the supply. */
  buyPrice: number;
  sellPrice: number;
  /** Quantity that should not move the price: a tenth of the supply or of a day's sales. */
  units: number;
  profitPerUnit: number;
  roi: number;
  profit: number;
  rate: number | null;
}

/** Commodities whose cheapest tenth costs less than usual, after the cut on resale. */
export function findDips(analytics: MarketAnalytics): Dip[] {
  const deals: Dip[] = [];
  for (const itemId of analytics.expansionItems) {
    const stats = analytics.stats.get(itemId);
    if (stats?.market !== "commodity" || !stats.steady || stats.typical === null || stats.typical30 === null || stats.priceP10 === null || !stats.movedPerDay) continue;
    const buyPrice = stats.priceP10;
    // A price that was only recently high is not what it usually sells for.
    const sellPrice = Math.round(Math.min(stats.typical, stats.typical30));
    const profitPerUnit = Math.floor(sellPrice * (1 - AUCTION_CUT)) - buyPrice;
    const roi = profitPerUnit / buyPrice;
    if (roi < 0.03) continue;
    const units = Math.max(1, Math.floor(Math.min(stats.quantity, stats.movedPerDay) * 0.1));
    deals.push({ itemId, buyPrice, sellPrice, units, profitPerUnit, roi, profit: profitPerUnit * units, rate: reversionRate(analytics, buyPrice / stats.typical - 1)?.rate ?? null });
  }
  return deals.sort((a, b) => b.profit - a.profit);
}

export interface Spike { itemId: number; deviation: number; rate: number | null }

/** Commodities well above their usual price: a time to sell. */
export function findSpikes(analytics: MarketAnalytics): Spike[] {
  return [...analytics.expansionItems].flatMap((itemId) => {
    const stats = analytics.stats.get(itemId);
    if (stats?.market !== "commodity" || !stats.steady || stats.deviation === null || stats.deviation < 0.2) return [];
    return [{ itemId, deviation: stats.deviation, rate: reversionRate(analytics, stats.deviation)?.rate ?? null }];
  }).sort((a, b) => analytics.stats.get(b.itemId)!.turnover! * b.deviation - analytics.stats.get(a.itemId)!.turnover! * a.deviation);
}
