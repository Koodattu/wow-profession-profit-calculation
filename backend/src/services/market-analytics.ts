import { and, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { env } from "../config/env";
import { game } from "../config/game";
import { db } from "../db";
import { historyFiles, itemExpansions, items, marketDays } from "../db/schema";
import { scanHistoryFile, type HistoryFile } from "./history-file";
import { MAX_ITEM_EXPANSION } from "./item-expansion-data";
import { getSales, MIN_SALES_DAYS, type RegionSales } from "./sales";

// Whole-market statistics derived from history the app already stores. Sealed
// days are read once per process, and only today and yesterday are read again
// after each refresh. Days whose hourly prices are gone left a summary behind.
export const WINDOW_DAYS = 120;
export const SPARK_DAYS = 30;
const DAY_MS = 86_400_000;
const MIN_AUCTIONS = 12;
const MAX_NOISE = 0.25;
/** An hour that takes more than this many usual hours' worth of stock saw it expire or be cancelled, not bought. */
const MAX_DROP = 3;
/** Fewer counted sales may be costly listings taken down early, and would put joke prices among the most traded. */
const MIN_SOLD = 5;

/** One UTC day of one market. Rows are aligned across the arrays. */
interface DaySummary {
  day: string;
  itemIds: Int32Array;
  /** Commodities: median of the hourly lowest prices. Realm items: median of the realms' daily lows. */
  price: Float64Array;
  quantity: Float64Array;
  /** Units that seem to have been bought, scaled to 24 hours. NaN when too few hours were observed. */
  moved: Float64Array;
  /** Followed commodities only: 24 hourly values per item. */
  hourlyIds: Int32Array;
  hourlyPrice: Float32Array;
  hourlyQuantity: Float32Array;
}

interface RecentPrices { time: number[]; price: number[]; quantity: number[] }

export interface ItemStats {
  itemId: number;
  market: "commodity" | "realm";
  /** Current lowest price. Realm items use the median of the realms' lows. */
  price: number;
  quantity: number;
  numAuctions: number;
  /** Median daily price of the previous 14 days. */
  typical: number | null;
  /** Fractions: 0.12 is +12%. */
  change1d: number | null;
  change7d: number | null;
  change30d: number | null;
  change90d: number | null;
  /** Median daily price of the previous 30 days. */
  typical30: number | null;
  /** Current price against typical. -0.2 is 20% cheaper than usual. */
  deviation: number | null;
  low30: number | null;
  high30: number | null;
  /** Listed units against the previous 14 days. */
  supplyChange: number | null;
  movedPerDay: number | null;
  /** Copper moved per day at the typical price, or the current one while there is no typical price. Null when hardly any sold. */
  turnover: number | null;
  /** Price at which the cheapest tenth of the supply is bought. Commodities only. */
  priceP10: number | null;
  /** Median day-to-day price move over 14 days, as a fraction. */
  noise: number | null;
  /** Traded often and evenly enough for its changes to mean something. */
  steady: boolean;
  spark: (number | null)[];
}

export interface MarketAnalytics {
  regionId: string;
  observedAt: Date;
  days: string[];
  stats: Map<number, ItemStats>;
  /** Daily prices aligned with `days`. */
  daily: Map<number, Float64Array>;
  commodityDays: DaySummary[];
  /** Items whose market is analysed: the newest expansion, or every commodity. */
  expansionItems: Set<number>;
}

export function median(values: ArrayLike<number>): number {
  const sorted = Float64Array.from(values).filter((value) => !Number.isNaN(value)).sort();
  if (sorted.length === 0) return NaN;
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

const dayText = (time: number) => new Date(time).toISOString().slice(0, 10);
const ratio = (value: number, base: number) => (Number.isFinite(value) && base > 0 ? value / base - 1 : null);

/**
 * Units probably bought between each observation and the next. A block of listings that
 * goes at once did not find buyers: against counted sales, leaving such hours whole doubled the total.
 */
export function unitsBought(quantity: ArrayLike<number>): number[] {
  const drops = Array.from({ length: Math.max(0, quantity.length - 1) }, (_, i) => Math.max(0, quantity[i]! - quantity[i + 1]!));
  const usual = median(drops.filter((drop) => drop > 0));
  return drops.map((drop) => (drop > MAX_DROP * usual ? MAX_DROP * usual : drop));
}

/** The units of `unitsBought`, scaled to a full day. */
export function unitsMoved(quantity: ArrayLike<number>): number {
  const known = unitsBought(quantity).filter((units) => !Number.isNaN(units));
  return known.length < 11 ? NaN : known.reduce((sum, units) => sum + units, 0) * 24 / known.length;
}

/** Typical size of a daily price step, so a wall of 950g joke listings is not mistaken for a market. */
function dailyNoise(series: ArrayLike<number>): number {
  const steps: number[] = [];
  for (let i = 1; i < series.length; i++) {
    const step = Math.abs(Math.log(series[i]! / series[i - 1]!));
    if (Number.isFinite(step)) steps.push(step);
  }
  return steps.length >= 5 ? median(steps) : NaN;
}

class DayBuilder {
  private readonly rows: Array<[number, number, number, number]> = [];
  private readonly hours: Array<[number, Float32Array, Float32Array]> = [];
  constructor(private readonly day: string, private readonly hourlyFor: Set<number>) {}

  commodity(itemId: number, hourOf: (index: number) => number, price: ArrayLike<number>, quantity: ArrayLike<number>) {
    let total = 0;
    for (let i = 0; i < quantity.length; i++) total += quantity[i]!;
    this.rows.push([itemId, median(price), total / quantity.length, unitsMoved(quantity)]);
    if (this.hourlyFor.has(itemId)) {
      const prices = new Float32Array(24).fill(NaN);
      const quantities = new Float32Array(24).fill(NaN);
      for (let i = 0; i < price.length; i++) {
        prices[hourOf(i)] = price[i]!;
        quantities[hourOf(i)] = quantity[i]!;
      }
      this.hours.push([itemId, prices, quantities]);
    }
  }

  realm(itemId: number, lows: number[], quantity: number) {
    this.rows.push([itemId, median(lows), quantity, NaN]);
  }

  build(): DaySummary {
    const hourlyPrice = new Float32Array(this.hours.length * 24);
    const hourlyQuantity = new Float32Array(this.hours.length * 24);
    this.hours.forEach(([, prices, quantities], index) => {
      hourlyPrice.set(prices, index * 24);
      hourlyQuantity.set(quantities, index * 24);
    });
    return {
      day: this.day,
      itemIds: Int32Array.from(this.rows, (row) => row[0]),
      price: Float64Array.from(this.rows, (row) => row[1]),
      quantity: Float64Array.from(this.rows, (row) => row[2]),
      moved: Float64Array.from(this.rows, (row) => row[3]),
      hourlyIds: Int32Array.from(this.hours, (row) => row[0]),
      hourlyPrice,
      hourlyQuantity,
    };
  }
}

type Source = "commodity_snapshots" | "realm_daily";

const hourOfSeries = (times: ArrayLike<string>) => (index: number) => Number(times[index]!.slice(11, 13));

/** Commodities whose hourly pattern is worth looking at. */
async function followedItems(): Promise<Set<number>> {
  const rows = await (game.newestExpansionOnly
    ? db.select({ id: itemExpansions.itemId }).from(itemExpansions).where(eq(itemExpansions.expansion, MAX_ITEM_EXPANSION))
    : db.select({ id: items.id }).from(items).where(eq(items.marketType, "commodity")));
  return new Set(rows.map((row) => row.id));
}

async function readSealedDay(source: Source, file: HistoryFile, regionId: string, hourlyFor: Set<number>): Promise<DaySummary> {
  const builder = new DayBuilder(file.day, hourlyFor);
  const realms = new Map<number, { lows: number[]; quantity: number }>();
  for await (const batch of scanHistoryFile(env.HISTORY_ARCHIVE_DIR, file)) {
    for (const series of batch) {
      if (series.region !== regionId) continue;
      if (source === "commodity_snapshots") {
        builder.commodity(series.itemId, hourOfSeries(series.times), series.price, series.quantity);
      } else {
        const item = realms.get(series.itemId) ?? { lows: [], quantity: 0 };
        item.lows.push(series.price[0]!);
        item.quantity += series.quantity[0] || 0;
        realms.set(series.itemId, item);
      }
    }
  }
  for (const [itemId, item] of realms) builder.realm(itemId, item.lows, item.quantity);
  return builder.build();
}

/** Writes the final daily figures of every commodity from a sealed day of hourly prices. */
export async function summarizeCommodityDay(file: HistoryFile): Promise<void> {
  const builders = new Map<string, DayBuilder>();
  const followed = await followedItems();
  for await (const batch of scanHistoryFile(env.HISTORY_ARCHIVE_DIR, file)) {
    for (const series of batch) {
      let builder = builders.get(series.region);
      if (!builder) builders.set(series.region, builder = new DayBuilder(file.day, followed));
      builder.commodity(series.itemId, hourOfSeries(series.times), series.price, series.quantity);
    }
  }
  for (const [regionId, builder] of builders) {
    const { itemIds, price, quantity, moved, hourlyIds, hourlyQuantity } = builder.build();
    const values = { samples: 24, itemIds: [...itemIds], prices: [...price], quantities: [...quantity], moved: [...moved], hourlyIds: [...hourlyIds], hourlyQuantities: [...hourlyQuantity], sold: null };
    await db.insert(marketDays).values({ regionId, day: file.day, market: "commodity", ...values })
      .onConflictDoUpdate({ target: [marketDays.regionId, marketDays.market, marketDays.day], set: values });
  }
}

async function readSummarizedDays(regionId: string, from: string, known: ReadonlyMap<string, DaySummary>): Promise<DaySummary[]> {
  const commodities = and(eq(marketDays.regionId, regionId), eq(marketDays.market, "commodity"));
  const days = await db.select({ day: marketDays.day }).from(marketDays)
    .where(and(commodities, gte(marketDays.day, from), isNotNull(marketDays.moved)));
  const missing = days.filter(({ day }) => !known.has(day)).map(({ day }) => day);
  if (!missing.length) return [];
  const rows = await db.select().from(marketDays).where(and(commodities, inArray(marketDays.day, missing)));
  return rows.map((row) => ({
    day: row.day, itemIds: Int32Array.from(row.itemIds), price: Float64Array.from(row.prices),
    quantity: Float64Array.from(row.quantities), moved: Float64Array.from(row.moved!),
    hourlyIds: Int32Array.from(row.hourlyIds ?? []), hourlyPrice: new Float32Array(), hourlyQuantity: Float32Array.from(row.hourlyQuantities ?? []),
  }));
}

async function readMutableCommodityDay(day: string, regionId: string, hourlyFor: Set<number>, recent: Map<number, RecentPrices> | null): Promise<DaySummary> {
  const builder = new DayBuilder(day, hourlyFor);
  const rows = await db.execute<{ item_id: number; times: number[]; prices: string[]; quantities: string[] }>(sql`
    SELECT item_id, array_agg(extract(epoch FROM snapshot_time)::int ORDER BY snapshot_time) AS times,
      array_agg(min_price ORDER BY snapshot_time) AS prices, array_agg(total_quantity ORDER BY snapshot_time) AS quantities
    FROM commodity_snapshots
    WHERE region_id = ${regionId} AND snapshot_time >= ${day}::date::timestamp AT TIME ZONE 'UTC'
      AND snapshot_time < (${day}::date + 1)::timestamp AT TIME ZONE 'UTC'
    GROUP BY item_id
  `);
  for (const row of rows) {
    const itemId = Number(row.item_id);
    const times = Array.from(row.times, Number);
    const prices = Array.from(row.prices, Number);
    const quantities = Array.from(row.quantities, Number);
    builder.commodity(itemId, (i) => new Date(times[i]! * 1000).getUTCHours(), prices, quantities);
    if (recent) {
      const item = recent.get(itemId) ?? { time: [], price: [], quantity: [] };
      item.time.push(...times.map((time) => time * 1000));
      item.price.push(...prices);
      item.quantity.push(...quantities);
      recent.set(itemId, item);
    }
  }
  return builder.build();
}

async function readMutableRealmDays(regionId: string, from: string): Promise<DaySummary[]> {
  const rows = await db.execute<{ item_id: number; day: string; price: string; quantity: string }>(sql`
    SELECT item_id, date::text AS day, percentile_cont(0.5) WITHIN GROUP (ORDER BY min_buyout) AS price, sum(avg_quantity) AS quantity
    FROM realm_daily WHERE region_id = ${regionId} AND date >= ${from}::date GROUP BY item_id, date
  `);
  const builders = new Map<string, DayBuilder>();
  for (const row of rows) {
    const builder = builders.get(row.day) ?? new DayBuilder(row.day, new Set());
    builder.realm(Number(row.item_id), [Number(row.price)], Number(row.quantity));
    builders.set(row.day, builder);
  }
  return [...builders.values()].map((builder) => builder.build());
}

interface CurrentQuote { item_id: number; price: string; quantity: string; auctions: number; p10: string | null }

function buildStats(
  commodityDays: DaySummary[], realmDays: DaySummary[], recent: Map<number, RecentPrices>,
  commodities: Iterable<CurrentQuote>, realmItems: Iterable<CurrentQuote>, sales: RegionSales, observedAt: Date, days: string[],
) {
  const today = dayText(observedAt.getTime());
  const dayIndex = new Map(days.map((day, index) => [day, index]));
  const daily = new Map<number, Float64Array>();
  const stats = new Map<number, ItemStats>();
  const last = days.length - 1;

  function columns(summaries: DaySummary[]) {
    const quantity = new Map<number, Float64Array>();
    const moved = new Map<number, Float64Array>();
    const prices = new Map<number, Float64Array>();
    for (const summary of summaries) {
      const index = dayIndex.get(summary.day);
      if (index === undefined) continue;
      summary.itemIds.forEach((itemId, row) => {
        let price = prices.get(itemId);
        if (!price) {
          prices.set(itemId, price = new Float64Array(days.length).fill(NaN));
          quantity.set(itemId, new Float64Array(14).fill(NaN));
          moved.set(itemId, new Float64Array(7).fill(NaN));
        }
        price[index] = summary.price[row]!;
        // Today is incomplete, so the baselines stop at yesterday.
        const age = last - index;
        if (summary.day !== today && age >= 1 && age <= 14) quantity.get(itemId)![age - 1] = summary.quantity[row]!;
        if (summary.day !== today && age >= 1 && age <= 7) moved.get(itemId)![age - 1] = summary.moved[row]!;
      });
    }
    return { prices, quantity, moved };
  }

  function add(market: ItemStats["market"], quotes: Iterable<CurrentQuote>, summaries: DaySummary[]) {
    const { prices, quantity, moved } = columns(summaries);
    for (const quote of quotes) {
      const itemId = Number(quote.item_id);
      const price = Number(quote.price);
      const series = prices.get(itemId) ?? new Float64Array(days.length).fill(NaN);
      const observations = recent.get(itemId);
      // One hour without cheap stock makes the lowest listing jump. Compare
      // the median of three observations so such an hour is not a trend.
      const level = observations ? median(observations.price.slice(-3)) : price;
      const reference = (age: number) => median(series.subarray(Math.max(0, last - age - 1), Math.max(0, last - age + 2)));
      let yesterday = series[last - 1] ?? NaN;
      if (observations) {
        const target = observedAt.getTime() - DAY_MS;
        yesterday = median(observations.price.filter((_, i) => Math.abs(observations.time[i]! - target) <= 2 * 3_600_000));
      }
      const baseline = series.subarray(Math.max(0, last - 14), last);
      const known = baseline.filter((value) => !Number.isNaN(value));
      const typical = known.length >= 5 ? median(known) : null;
      const month = series.subarray(Math.max(0, last - 29)).filter((value) => !Number.isNaN(value));
      const units = Number(quote.quantity);
      const usualUnits = median(quantity.get(itemId) ?? []);
      const movedDays = (moved.get(itemId) ?? new Float64Array()).filter((value) => !Number.isNaN(value));
      const listedLess = movedDays.length >= 3 ? movedDays.reduce((sum, value) => sum + value, 0) / movedDays.length : null;
      // Counted sales replace the estimate from shrinking supply once there are enough days of them. An item without any did not sell.
      const counted = sales.days >= MIN_SALES_DAYS ? sales.items.get(itemId) ?? { sold: 0, soldPerDay: 0 } : null;
      const movedPerDay = counted ? counted.soldPerDay : listedLess;
      const noise = dailyNoise(baseline);
      const auctions = Number(quote.auctions);
      const turnover = movedPerDay === null || (counted && counted.sold < MIN_SOLD) ? null : movedPerDay * (typical ?? price);
      const spark = Array.from(series.subarray(Math.max(0, days.length - SPARK_DAYS)), (value) => (Number.isNaN(value) ? null : Math.round(value)));
      spark[spark.length - 1] = Math.round(level);
      daily.set(itemId, series);
      stats.set(itemId, {
        itemId, market, price, quantity: units, numAuctions: auctions, typical,
        change1d: ratio(level, yesterday), change7d: ratio(level, reference(7)), change30d: ratio(level, reference(30)), change90d: ratio(level, reference(90)),
        typical30: month.length >= 7 ? median(month) : null,
        deviation: typical === null ? null : ratio(price, typical),
        low30: month.length >= 7 ? month.reduce((a, b) => Math.min(a, b)) : null,
        high30: month.length >= 7 ? month.reduce((a, b) => Math.max(a, b)) : null,
        supplyChange: known.length >= 5 ? ratio(units, usualUnits) : null,
        movedPerDay, turnover, priceP10: quote.p10 === null ? null : Number(quote.p10),
        noise: Number.isNaN(noise) ? null : noise,
        steady: auctions >= MIN_AUCTIONS && (turnover ?? 0) >= game.minTurnover && noise <= MAX_NOISE,
        spark,
      });
    }
  }

  add("realm", realmItems, realmDays);
  add("commodity", commodities, commodityDays);
  return { stats, daily };
}

function createState() {
  return {
    commodityDays: new Map<string, DaySummary>(),
    realmDays: new Map<string, DaySummary>(),
    current: null as MarketAnalytics | null,
    key: "",
    building: null as Promise<MarketAnalytics | null> | null,
  };
}

const states = new Map<string, ReturnType<typeof createState>>();

function regionState(regionId: string) {
  let state = states.get(regionId);
  if (!state) states.set(regionId, state = createState());
  return state;
}

/** Identifies the newest market data, for caches that must follow it. */
export async function getObservation(regionId: string) {
  const [row] = await db.execute<{ run: string | null; observed: string | null }>(sql`
    SELECT max(sync_run_id)::text AS run, max(observed_at) FILTER (WHERE connected_realm_id = 0)::text AS observed
    FROM market_observations WHERE region_id = ${regionId}
  `);
  return row?.observed ? { key: `${regionId}:${row.run}`, observedAt: new Date(row.observed) } : null;
}

async function build(regionId: string, key: string, observedAt: Date): Promise<MarketAnalytics> {
  const started = performance.now();
  const state = regionState(regionId);
  const today = Date.parse(`${dayText(observedAt.getTime())}T00:00:00Z`);
  const days = Array.from({ length: WINDOW_DAYS }, (_, index) => dayText(today - (WINDOW_DAYS - 1 - index) * DAY_MS));
  const mutableFrom = days[WINDOW_DAYS - 2]!;
  const expansionItems = await followedItems();

  for (const cache of [state.commodityDays, state.realmDays]) {
    for (const day of cache.keys()) if (day < days[0]!) cache.delete(day);
  }
  const files = await db.select().from(historyFiles).where(and(
    inArray(historyFiles.source, ["commodity_snapshots", "realm_daily"]), gte(historyFiles.day, days[0]!),
  ));
  for (const file of files) {
    const cache = file.source === "realm_daily" ? state.realmDays : state.commodityDays;
    if (!cache.has(file.day)) cache.set(file.day, await readSealedDay(file.source as Source, file as HistoryFile, regionId, expansionItems));
  }
  for (const summary of await readSummarizedDays(regionId, days[0]!, state.commodityDays)) state.commodityDays.set(summary.day, summary);
  const recent = new Map<number, RecentPrices>();
  const [oldest] = await db.execute<{ day: string | null }>(sql`
    SELECT min(snapshot_time AT TIME ZONE 'UTC')::date::text AS day FROM commodity_snapshots WHERE region_id = ${regionId}
  `);
  for (const day of days) {
    const mutable = day >= mutableFrom;
    if (!oldest?.day || day < oldest.day || (!mutable && state.commodityDays.has(day))) continue;
    state.commodityDays.set(day, await readMutableCommodityDay(day, regionId, expansionItems, mutable ? recent : null));
  }
  for (const summary of await readMutableRealmDays(regionId, days[0]!)) state.realmDays.set(summary.day, summary);

  const commodities = await db.execute<CurrentQuote & Record<string, unknown>>(sql`
    SELECT item_id, min_price AS price, total_quantity AS quantity, num_auctions AS auctions, price_p10 AS p10
    FROM commodity_latest WHERE region_id = ${regionId}
  `);
  const realmItems = await db.execute<CurrentQuote & Record<string, unknown>>(sql`
    SELECT item_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY low) AS price, sum(quantity) AS quantity, sum(auctions)::int AS auctions, NULL AS p10
    FROM (
      SELECT item_id, connected_realm_id, min(min_buyout) AS low, sum(total_quantity) AS quantity, sum(num_auctions) AS auctions
      FROM realm_latest WHERE region_id = ${regionId}
        AND item_id IN (SELECT id FROM items WHERE is_crafted_output OR is_reagent)
      GROUP BY item_id, connected_realm_id
    ) per_realm GROUP BY item_id
  `);
  const commodityDays = days.flatMap((day) => state.commodityDays.get(day) ?? []);
  const { stats, daily } = buildStats(commodityDays, days.flatMap((day) => state.realmDays.get(day) ?? []),
    recent, commodities, realmItems, await getSales(regionId), observedAt, days);
  console.log(`[Analytics] ${regionId}: ${stats.size} items over ${commodityDays.length} days in ${Math.round(performance.now() - started)} ms`);
  state.key = key;
  return state.current = { regionId, observedAt, days, stats, daily, commodityDays, expansionItems };
}

/**
 * Statistics for the latest observation. After a refresh the previous result is
 * served while the new one is built; only the first caller ever waits.
 */
export async function getMarketAnalytics(regionId: string): Promise<MarketAnalytics | null> {
  const latest = await getObservation(regionId);
  if (!latest) return null;
  const state = regionState(regionId);
  if (state.current && state.key === latest.key) return state.current;
  state.building ??= build(regionId, latest.key, latest.observedAt)
    .catch((error) => {
      console.error("[Analytics] Could not build market statistics:", error);
      return state.current;
    })
    .finally(() => { state.building = null; });
  return state.current ?? state.building;
}
