import { sql } from "drizzle-orm";
import { db } from "../db";

/** Sell rates look back this far. */
const WINDOW_DAYS = 14;
/** The longest listing runs two days, so a shorter record knows sales but few expiries. */
export const MIN_SALES_DAYS = 2;
/** Fewer ended listings than this say little about the next one. */
const MIN_ENDED = 10;
const CACHE_MS = 10 * 60_000;

export interface Sales {
  sold: number;
  /** Everything that sold, expired or was cancelled. */
  ended: number;
  /** Share of the ended units that sold. Null when too few ended. */
  sellRate: number | null;
  soldPerDay: number;
  /** Median of the daily average sale prices. */
  price: number | null;
  /** Average hours from posting to sale. */
  hours: number | null;
}

export interface RegionSales {
  /** Days of listings followed, at most 14. */
  days: number;
  items: Map<number, Sales>;
  /** Forever gear apart by random suffix: `item:suffix bonus`. */
  versions: Map<string, Sales>;
}

type Row = { item_id: number; version: number | null; sold: string; ended: string; price: string | null; hours: number | null };

async function load(regionId: string): Promise<RegionSales> {
  // The first day on record began when counting did, not at midnight.
  const [span] = await db.execute<{ start: string | null; days: string | null }>(sql`
    SELECT start::text, extract(epoch FROM (now() AT TIME ZONE 'UTC') - start) / 86400 AS days FROM (
      SELECT CASE WHEN min(day) IS NOT NULL THEN greatest(min(day) + 1, (now() AT TIME ZONE 'UTC')::date - ${WINDOW_DAYS - 1}::int) END AS start FROM listing_outcomes WHERE region_id = ${regionId}
    ) record
  `);
  const days = Number(span?.days ?? 0);
  if (days < MIN_SALES_DAYS) return { days: Math.max(0, days), items: new Map(), versions: new Map() };
  const rows = await db.execute<Row>(sql`
    SELECT item_id, CASE WHEN grouping(version) = 0 THEN version END AS version, sum(sold) AS sold, sum(sold + expired + cancelled) AS ended,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY sold_value::float8 / nullif(sold, 0)) FILTER (WHERE sold > 0) AS price,
      sum(sold_hours) / nullif(sum(sold_aged), 0) AS hours
    FROM listing_outcomes
    WHERE region_id = ${regionId} AND day >= ${span!.start}::date
    GROUP BY GROUPING SETS ((item_id), (item_id, version))
  `);
  const items = new Map<number, Sales>();
  const versions = new Map<string, Sales>();
  for (const row of rows) {
    const sold = Number(row.sold);
    const ended = Number(row.ended);
    const sales: Sales = { sold, ended, sellRate: ended >= MIN_ENDED ? sold / ended : null, soldPerDay: sold / days,
      price: row.price === null ? null : Math.round(Number(row.price)), hours: row.hours === null ? null : Number(row.hours) };
    if (row.version === null) items.set(row.item_id, sales);
    else versions.set(`${row.item_id}:${row.version}`, sales);
  }
  return { days, items, versions };
}

const cache = new Map<string, { at: number; sales: Promise<RegionSales> }>();

/** What sold, and how readily, over the last two weeks. */
export function getSales(regionId: string): Promise<RegionSales> {
  const known = cache.get(regionId);
  if (known && Date.now() - known.at < CACHE_MS) return known.sales;
  const sales = load(regionId);
  cache.set(regionId, { at: Date.now(), sales });
  sales.catch(() => cache.delete(regionId));
  return sales;
}
