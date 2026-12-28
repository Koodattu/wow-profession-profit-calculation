import "./support/local-env";
import { afterAll, beforeAll, expect, test } from "bun:test";
import app from "../src/app";
import { sql } from "../src/db";
import { serverHourOfWeek } from "../src/services/server-time";

const itemIds = Array.from({ length: 24 }, (_, index) => 1_900_130_001 + index);
const cheap = itemIds[0]!;
const RUN = 1_900_130_001;
const [seeded] = await sql`SELECT sync_run_id, observed_at::text FROM market_observations WHERE region_id = 'eu' AND connected_realm_id = 0`;

beforeAll(async () => {
  // Five weeks of hourly prices around 100 gold that move by up to 15% and are a quarter higher on Saturdays and Sundays, server time.
  for (const [index, id] of itemIds.entries()) {
    await sql`INSERT INTO items (id, name, market_type, is_reagent, is_crafted_output, item_class, item_subclass) VALUES (${id}, ${`Forecast fixture ${id}`}, 'commodity', true, false, 'Tradeskill', 'Forecast herb')`;
    await sql`INSERT INTO item_expansions (item_id, expansion) VALUES (${id}, 12)`;
    await sql`INSERT INTO commodity_snapshots (region_id, item_id, snapshot_time, min_price, avg_price, median_price, max_price, total_quantity)
      SELECT 'eu', ${id}, hour, price, price, price, price, 5000 - 100 * extract(hour FROM hour AT TIME ZONE 'UTC')::int
      FROM (SELECT hour, (1000000 * (CASE WHEN extract(isodow FROM hour AT TIME ZONE 'Europe/Paris') >= 6 THEN 1.25 ELSE 1 END)
          * (1 + 0.15 * sin(extract(epoch FROM hour) / 86400 / (2 + ${index}::int % 5) + ${index}::int)))::bigint AS price
        FROM generate_series(date_trunc('hour', now()) - interval '37 days', date_trunc('hour', now()), interval '1 hour') hour) hours`;
  }
  // One of them has just become much cheaper than it ever was.
  await sql`UPDATE commodity_snapshots SET min_price = 500000, avg_price = 500000, median_price = 500000 WHERE item_id = ${cheap} AND snapshot_time > now() - interval '7 hours'`;
  await sql`INSERT INTO commodity_latest (region_id, item_id, sync_run_id, observed_at, min_price, avg_price, median_price, max_price, total_quantity, num_auctions, price_p10, price_p25)
    SELECT 'eu', item_id, ${RUN}, now(), min_price, min_price, min_price, min_price, 4000, 40, min_price, min_price FROM commodity_snapshots
    WHERE item_id IN ${sql(itemIds)} AND snapshot_time = date_trunc('hour', now())`;
  await sql`INSERT INTO market_observations (region_id, connected_realm_id, sync_run_id, observed_at) VALUES ('eu', 0, ${RUN}, now())
    ON CONFLICT (region_id, connected_realm_id) DO UPDATE SET sync_run_id = excluded.sync_run_id, observed_at = excluded.observed_at`;
}, 60_000);

afterAll(async () => {
  await sql`DELETE FROM market_observations WHERE sync_run_id = ${RUN}`;
  if (seeded) await sql`INSERT INTO market_observations (region_id, connected_realm_id, sync_run_id, observed_at) VALUES ('eu', 0, ${seeded.sync_run_id}, ${seeded.observed_at})`;
  await sql`DELETE FROM commodity_latest WHERE item_id IN ${sql(itemIds)}`;
  await sql`DELETE FROM commodity_snapshots WHERE item_id IN ${sql(itemIds)}`;
  await sql`DELETE FROM item_expansions WHERE item_id IN ${sql(itemIds)}`;
  await sql`DELETE FROM items WHERE id IN ${sql(itemIds)}`;
  await sql.end();
});

interface Move { item: { id: number }; buyPrice: number; sellPrice: number; sellAt: string; profitPerUnit: number; roi: number; path: number[] }

async function moves(query = "") {
  const response = await app.request(`/api/market/price-moves?subcategory=Forecast%20herb&category=Tradeskill${query}`);
  expect(response.status).toBe(200);
  return response.json() as Promise<{ days: number; moves: Move[]; week: number[] }>;
}

test("an item far below its usual price is worth buying now, and the time to sell can be limited", async () => {
  const { days, moves: any } = await moves();
  expect(days).toBeGreaterThanOrEqual(34);
  const move = any.find(({ item }) => item.id === cheap)!;
  expect(move.buyPrice).toBe(500_000);
  expect(move.sellPrice).toBeGreaterThan(600_000);
  expect(move.profitPerUnit).toBe(Math.floor(move.sellPrice * 0.95) - 500_000);
  expect(move.path).toHaveLength(29);
  expect(move.path[0]).toBe(0);
  for (const [sell, hours] of [["weekend", (hour: number) => hour >= 5 * 24], ["reset", (hour: number) => (hour >= 2 * 24 + 18 && hour < 3 * 24) || (hour >= 3 * 24 + 18 && hour < 4 * 24)]] as const) {
    const limited = await moves(`&sell=${sell}`);
    expect(limited.moves.length).toBeGreaterThan(0);
    for (const { sellAt } of limited.moves) expect(hours(serverHourOfWeek(new Date(sellAt)))).toBe(true);
  }
  expect((await app.request("/api/market/price-moves?sell=tonight")).status).toBe(400);
}, 30_000);

test("the week shows when this kind of item is dear, in server time", async () => {
  const { week } = await moves();
  expect(week).toHaveLength(56);
  expect(Math.min(...week.slice(40))).toBeGreaterThan(Math.max(...week.slice(0, 40)));
}, 30_000);
