import { sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import type { HistoryFile } from "./history-file";
import { summarizeCommodityDay, WINDOW_DAYS } from "./market-analytics";

const current = {
  commodity: (regionId: string) => sql`
    SELECT item_id, min_price::float8 AS price, total_quantity::float8 AS quantity FROM commodity_latest WHERE region_id = ${regionId}`,
  realm: (regionId: string) => sql`
    SELECT item_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY low) AS price, sum(quantity)::float8 AS quantity
    FROM (
      SELECT item_id, connected_realm_id, min(min_buyout) AS low, sum(total_quantity) AS quantity
      FROM realm_latest WHERE region_id = ${regionId} GROUP BY item_id, connected_realm_id
    ) per_realm GROUP BY item_id`,
} satisfies Record<string, (regionId: string) => SQL>;

/** Adds the prices just refreshed to today's average. An item that is not listed counts as zero units. */
export async function recordMarketDay(regionId: string, now = new Date()): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  for (const market of ["commodity", "realm"] as const) {
    await db.execute(sql`
      WITH latest AS (${current[market](regionId)}),
      earlier AS (SELECT samples, item_ids, prices, quantities FROM market_days WHERE region_id = ${regionId} AND market = ${market} AND day = ${day}::date),
      seen AS (SELECT listed.* FROM earlier, unnest(item_ids, prices, quantities) AS listed(item_id, price, quantity)),
      count AS (SELECT coalesce((SELECT samples FROM earlier), 0) AS samples),
      total AS (
        SELECT coalesce(seen.item_id, latest.item_id) AS item_id,
          coalesce(seen.quantity * samples, 0) + coalesce(latest.quantity, 0) AS units,
          coalesce(seen.price * seen.quantity * samples, 0) + coalesce(latest.price * latest.quantity, 0) AS value
        FROM seen FULL JOIN latest ON latest.item_id = seen.item_id CROSS JOIN count
      )
      INSERT INTO market_days (region_id, day, market, samples, item_ids, prices, quantities)
      SELECT ${regionId}, ${day}::date, ${market}, samples + 1, array_agg(item_id ORDER BY item_id),
        array_agg(value / units ORDER BY item_id), array_agg((units / (samples + 1))::real ORDER BY item_id)
      FROM total CROSS JOIN count WHERE units > 0 GROUP BY samples
      ON CONFLICT (region_id, market, day) DO UPDATE SET
        samples = excluded.samples, item_ids = excluded.item_ids, prices = excluded.prices, quantities = excluded.quantities
    `);
  }
}

/** Finishes days that are over: commodities from their sealed hourly prices, other items with the sales counted for them. */
export async function completeMarketDays(now = new Date()): Promise<number> {
  const analyzedFrom = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const files = await db.execute<HistoryFile & Record<string, unknown>>(sql`
    SELECT source, day::text, digest, rows FROM history_files file WHERE source = 'commodity_snapshots'
      AND NOT EXISTS (SELECT FROM market_days WHERE market = 'commodity' AND day = file.day AND moved IS NOT NULL
        AND (hourly_ids IS NOT NULL OR day < ${analyzedFrom}::date))
    ORDER BY day
  `);
  for (const file of files) await summarizeCommodityDay(file);
  await db.execute(sql`UPDATE market_days SET hourly_ids = NULL, hourly_quantities = NULL WHERE day < ${analyzedFrom}::date AND hourly_ids IS NOT NULL`);
  // Counting began partway through the first day of outcomes.
  const realm = await db.execute(sql`
    UPDATE market_days AS record SET moved = (
      SELECT array_agg(coalesce(sales.sold, 0)::real ORDER BY position)
      FROM unnest(record.item_ids) WITH ORDINALITY AS listed(item_id, position)
      LEFT JOIN (
        SELECT item_id, sum(sold) AS sold FROM listing_outcomes
        WHERE region_id = record.region_id AND day = record.day GROUP BY item_id
      ) sales ON sales.item_id = listed.item_id
    )
    WHERE market = 'realm' AND moved IS NULL AND day < (now() AT TIME ZONE 'UTC')::date
      AND day > (SELECT min(day) FROM listing_outcomes WHERE region_id = record.region_id)
    RETURNING day
  `);
  return files.length + realm.length;
}
