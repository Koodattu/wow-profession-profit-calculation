import { sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import { getObservation, median } from "./market-analytics";
import { MAX_PRICE } from "./profit-policy";

export type Market = "commodity" | "realm";

/** One kind of item on one day. */
interface TypeDay {
  market: Market;
  category: string | null;
  subcategory: string | null;
  rarity: number | null;
  /** Every listed unit at its item's lowest price, in copper. */
  value: number;
  units: number;
  /** Different items listed. */
  items: number;
  /** Copper that changed hands. Null while nothing is known about sales. */
  traded: number | null;
}

type Day = TypeDay[];

async function readDays(regionId: string, days: SQL): Promise<Map<string, Day>> {
  const rows = await db.execute<Omit<TypeDay, "value" | "units" | "traded"> & { day: string; value: number; units: number; traded: number | null }>(sql`
    SELECT record.day::text, record.market, item_class AS category, item_subclass AS subcategory, item_quality AS rarity,
      sum(price * quantity) AS value, sum(quantity::float8) AS units, count(*)::int AS items,
      sum(price * nullif(listed.moved, 'NaN')::float8) AS traded
    FROM market_days record, unnest(item_ids, prices, quantities, moved) AS listed(item_id, price, quantity, moved)
    JOIN items ON items.id = listed.item_id
    WHERE region_id = ${regionId} AND price <= ${MAX_PRICE} AND ${days}
    GROUP BY 1, 2, 3, 4, 5
  `);
  const result = new Map<string, Day>();
  for (const { day, ...row } of rows) {
    const list = result.get(day) ?? [];
    list.push({ ...row, value: Number(row.value), units: Number(row.units), traded: row.traded === null ? null : Number(row.traded) });
    result.set(day, list);
  }
  return result;
}

const cache = new Map<string, { key: string; days: Map<string, Day> }>();
const loading = new Map<string, Promise<Map<string, Day>>>();
/** Nightly maintenance still completes the last days. */
const MUTABLE_DAYS = 3;

async function load(regionId: string, key: string): Promise<Map<string, Day>> {
  const known = cache.get(regionId)?.days;
  const recent = sql`day >= (now() AT TIME ZONE 'UTC')::date - ${MUTABLE_DAYS}::int`;
  const days = known ? new Map([...known, ...await readDays(regionId, recent)]) : await readDays(regionId, sql`true`);
  cache.set(regionId, { key, days });
  return days;
}

/** Days are read once per process, the last ones again after each refresh. */
async function getDays(regionId: string): Promise<Map<string, Day>> {
  const observation = await getObservation(regionId);
  const known = cache.get(regionId);
  if (!observation || known?.key === observation.key) return known?.days ?? new Map();
  let run = loading.get(regionId);
  if (!run) {
    run = load(regionId, observation.key).finally(() => loading.delete(regionId));
    loading.set(regionId, run);
  }
  return run;
}

export interface TotalsQuery {
  regionId: string;
  market?: Market;
  category?: string;
  subcategory?: string;
  rarity?: number;
}

export interface MarketPoint { day: string; value: number; units: number; items: number; traded: number | null }

export interface MarketType {
  category: string | null;
  /** Set on the rows below a chosen category. */
  subcategory?: string | null;
  value: number;
  units: number;
  items: number;
  traded: number | null;
  /** Listed value against its median of the days around then, as fractions. */
  change7d: number | null;
  change30d: number | null;
  spark: (number | null)[];
}

export interface MarketTotals {
  points: MarketPoint[];
  types: MarketType[];
}

/**
 * Early on only some items were recorded. Such days would make the market look
 * as if it had doubled overnight, so the record starts after the last such step.
 */
export function comparableDays<T extends { items: number }>(days: T[]): T[] {
  let start = 0;
  for (let i = 1; i < days.length; i++) if (days[i - 1]!.items < days[i]!.items / 2) start = i;
  return days.slice(start);
}

const DAY_MS = 86_400_000;
const SPARK_DAYS = 30;
/** Sales swing with the weekday, so a day is shown as the average of a week. */
const TRADED_DAYS = 7;

function sum(rows: TypeDay[], day: string): MarketPoint {
  const point: MarketPoint = { day, value: 0, units: 0, items: 0, traded: null };
  for (const row of rows) {
    point.value += row.value;
    point.units += row.units;
    point.items += row.items;
    if (row.traded !== null) point.traded = (point.traded ?? 0) + row.traded;
  }
  return point;
}

function describe(points: Map<string, MarketPoint>, dates: string[]): Omit<MarketType, "category" | "subcategory"> {
  const latest = points.get(dates.at(-1)!) ?? { value: 0, units: 0, items: 0 };
  const valueAt = (age: number) => points.get(dates[dates.length - 1 - age] ?? "")?.value ?? NaN;
  const change = (age: number) => {
    const before = median([valueAt(age - 1), valueAt(age), valueAt(age + 1)]);
    return before > 0 ? latest.value / before - 1 : null;
  };
  const traded = dates.slice(-TRADED_DAYS - 1).flatMap((day) => points.get(day)?.traded ?? []);
  return {
    value: latest.value, units: latest.units, items: latest.items,
    traded: traded.length ? traded.reduce((total, value) => total + value, 0) / traded.length : null,
    change7d: change(7), change30d: change(30), spark: dates.slice(-SPARK_DAYS).map((day) => points.get(day)?.value ?? null),
  };
}

function groupBy(days: Map<string, Day>, key: (row: TypeDay) => string | null) {
  const groups = new Map<string | null, Map<string, TypeDay[]>>();
  for (const [day, rows] of days) {
    for (const row of rows) {
      const id = key(row);
      let group = groups.get(id);
      if (!group) groups.set(id, group = new Map());
      const list = group.get(day) ?? [];
      list.push(row);
      group.set(day, list);
    }
  }
  return groups;
}

/** Everything listed in a region per day, as a whole and by kind of item. */
export async function getMarketTotals({ regionId, market, category, subcategory, rarity }: TotalsQuery): Promise<MarketTotals> {
  const all = [...await getDays(regionId)].sort(([a], [b]) => a.localeCompare(b));
  const markets: Market[] = market ? [market] : ["commodity", "realm"];
  const starts = markets.map((name) =>
    comparableDays(all.flatMap(([day, rows]) => {
      const items = rows.reduce((count, row) => count + (row.market === name ? row.items : 0), 0);
      return items ? [{ day, items }] : [];
    }))[0]?.day ?? "9999");
  const days = new Map<string, Day>();
  for (const [day, rows] of all) {
    if (starts.some((start) => day < start)) continue;
    // A day is a total only when every market asked for is on record, and so are its sales.
    if (!markets.every((name) => rows.some((row) => row.market === name))) continue;
    const salesKnown = markets.every((name) => rows.some((row) => row.market === name && row.traded !== null));
    const matching = rows.filter((row) => markets.includes(row.market) && (rarity === undefined || row.rarity === rarity))
      .map((row) => salesKnown ? row : { ...row, traded: null });
    if (matching.length) days.set(day, matching);
  }
  if (!days.size) return { points: [], types: [] };
  const known = [...days.keys()];
  const first = Date.parse(known[0]!);
  const dates = Array.from({ length: (Date.parse(known.at(-1)!) - first) / DAY_MS + 1 }, (_, index) => new Date(first + index * DAY_MS).toISOString().slice(0, 10));
  const totals = (group: Map<string, TypeDay[]>) => new Map([...group].map(([day, rows]) => [day, sum(rows, day)]));
  const rowsOf = <T extends object>(groups: Map<string | null, Map<string, TypeDay[]>>, name: (id: string | null) => T) =>
    [...groups].map(([id, group]) => ({ ...name(id), ...describe(totals(group), dates) })).filter((row) => row.units > 0).sort((a, b) => b.value - a.value);

  const chosen = (row: TypeDay) => (category === undefined || (row.category ?? "unknown") === category)
    && (subcategory === undefined || (row.subcategory ?? "unknown") === subcategory);
  const inCategory = new Map([...days].map(([day, rows]) => [day, rows.filter((row) => (row.category ?? "unknown") === category)]));
  return {
    points: known.flatMap((day) => { const rows = days.get(day)!.filter(chosen); return rows.length ? [sum(rows, day)] : []; }),
    types: [
      ...rowsOf(groupBy(days, (row) => row.category), (id) => ({ category: id })),
      ...category === undefined ? [] : rowsOf(groupBy(inCategory, (row) => row.subcategory), (id) => ({ category, subcategory: id })),
    ],
  };
}
