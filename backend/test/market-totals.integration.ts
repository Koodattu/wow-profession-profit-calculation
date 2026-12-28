import "./support/local-env";
import { afterAll, beforeAll, expect, test } from "bun:test";
import app from "../src/app";
import { sql } from "../src/db";
import { completeMarketDays, recordMarketDay } from "../src/services/market-days";
import { comparableDays, getMarketTotals } from "../src/services/market-totals";

const REGION = "totals-test";
const [HERB, ORE, SWORD, HOARD] = [1_900_093_001, 1_900_093_002, 1_900_093_003, 1_900_093_004];
const REALMS = [1_900_093, 1_900_094, 1_900_095];
const DAY_MS = 86_400_000;
const today = Date.parse(new Date().toISOString().slice(0, 10));
const day = (ago: number) => new Date(today - ago * DAY_MS).toISOString().slice(0, 10);
let variantId: number;

async function clean() {
  for (const table of ["market_days", "listing_outcomes", "market_observations", "commodity_latest", "realm_latest"]) await sql`DELETE FROM ${sql(table)} WHERE region_id = ${REGION}`;
  await sql`DELETE FROM regions WHERE id = ${REGION}`;
  await sql`DELETE FROM realm_variants WHERE variant_key = 'totals-test'`;
  await sql`DELETE FROM items WHERE id IN ${sql([HERB, ORE, SWORD, HOARD])}`;
}
beforeAll(async () => {
  await clean();
  await sql`INSERT INTO regions (id, name, api_host) VALUES (${REGION}, 'Totals', 'test.invalid')`;
  await sql`INSERT INTO items (id, name, item_class, item_subclass, item_quality, inventory_type) VALUES
    (${HERB}, 'Test herb', 'Tradeskill', 'Herb', 1, NULL), (${ORE}, 'Test ore', 'Tradeskill', 'Metal & Stone', 2, NULL),
    (${SWORD}, 'Test sword', 'Weapon', 'Sword', 2, 'One-Hand'), (${HOARD}, 'Test joke price', NULL, NULL, 1, NULL)`;
  const [variant] = await sql`INSERT INTO realm_variants (variant_key, bonus_lists, modifiers) VALUES ('totals-test', '[]', '[]') RETURNING id`;
  variantId = variant!.id;
});
afterAll(async () => { await clean(); await sql.end(); });

const commodity = (id: number, price: number, quantity: number) => sql`INSERT INTO commodity_latest
  (region_id, item_id, sync_run_id, observed_at, min_price, avg_price, median_price, max_price, total_quantity, num_auctions, price_p10, price_p25)
  VALUES (${REGION}, ${id}, 1, now(), ${price}, ${price}, ${price}, ${price}, ${quantity}, 1, ${price}, ${price})
  ON CONFLICT (region_id, item_id) DO UPDATE SET min_price = excluded.min_price, total_quantity = excluded.total_quantity`;
const record = (ago: number, market: string, ids: number[], prices: number[], quantities: number[], sold: number[] | null) => sql`INSERT INTO market_days
  (region_id, day, market, samples, item_ids, prices, quantities, sold) VALUES (${REGION}, ${day(ago)}, ${market}, 24, ${ids}, ${prices}, ${quantities}, ${sold})`;
const observed = (run: number) => sql`INSERT INTO market_observations (region_id, connected_realm_id, sync_run_id, observed_at) VALUES (${REGION}, 0, ${run}, now())
  ON CONFLICT (region_id, connected_realm_id) DO UPDATE SET sync_run_id = excluded.sync_run_id`;

test("a day is the average of its updates, with units that are gone counted as none", async () => {
  await commodity(HERB, 100, 30); await commodity(ORE, 50, 10);
  for (const [index, price] of [300, 100, 900].entries()) {
    await sql`INSERT INTO realm_latest (region_id, connected_realm_id, item_id, variant_id, sync_run_id, observed_at, min_buyout, avg_buyout, median_buyout, max_buyout, total_quantity, num_auctions)
      VALUES (${REGION}, ${REALMS[index]!}, ${SWORD}, ${variantId}, 1, now(), ${price}, ${price}, ${price}, ${price}, 2, 2)`;
  }
  const noon = new Date(today + 12 * 3_600_000);
  await recordMarketDay(REGION, noon);
  await commodity(HERB, 200, 10);
  await sql`DELETE FROM commodity_latest WHERE region_id = ${REGION} AND item_id = ${ORE}`;
  await recordMarketDay(REGION, noon);
  const rows = await sql`SELECT market, samples, item_ids, prices, quantities, sold FROM market_days WHERE region_id = ${REGION} ORDER BY market`;
  expect([...rows]).toEqual([
    // 30 herbs at 100 and 10 at 200 are 20 on average, at 125 each.
    { market: "commodity", samples: 2, item_ids: [HERB, ORE], prices: [125, 50], quantities: [20, 5], sold: null },
    // The middle of the realms' lowest prices, and the units of all of them.
    { market: "realm", samples: 2, item_ids: [SWORD], prices: [300], quantities: [6], sold: null },
  ]);
});

test("finished days get the sales counted for them, except the first one", async () => {
  await record(2, "realm", [SWORD], [300], [6], null);
  await record(1, "realm", [SWORD], [300], [6], null);
  await record(1, "commodity", [HERB, ORE], [100, 50], [10, 20], null);
  for (const ago of [2, 1]) await sql`INSERT INTO listing_outcomes (region_id, item_id, version, day, sold, expired, cancelled, sold_value, sold_hours, sold_aged) VALUES
    (${REGION}, ${SWORD}, 1, ${day(ago)}, 3, 0, 0, 900, 3, 3), (${REGION}, ${SWORD}, 2, ${day(ago)}, 1, 0, 0, 300, 1, 1), (${REGION}, ${ORE}, 0, ${day(ago)}, 7, 9, 0, 350, 1, 1)`;
  await completeMarketDays();
  const rows = await sql`SELECT day::text, sold FROM market_days WHERE region_id = ${REGION} AND market = 'realm' ORDER BY day`;
  expect([...rows]).toEqual([{ day: day(2), sold: null }, { day: day(1), sold: [4] }, { day: day(0), sold: null }]);
  // Nine ore expired and no herb sold.
  const [commodities] = await sql`SELECT sold FROM market_days WHERE region_id = ${REGION} AND market = 'commodity' AND day = ${day(1)}`;
  expect(commodities!.sold).toEqual([0, 7]);
});

test("totals cover whole markets only and can be narrowed to a kind of item", async () => {
  await sql`DELETE FROM market_days WHERE region_id = ${REGION}`;
  await record(3, "commodity", [HERB, ORE, HOARD], [100, 50, 1e14], [10, 20, 1], [4, 0, 1]);
  await record(2, "commodity", [HERB, ORE], [100, 50], [10, 20], [4, 2]);
  await record(1, "commodity", [HERB, ORE], [200, 50], [10, 20], [1, 2]);
  await record(3, "realm", [SWORD], [300], [6], [2]);
  await record(1, "realm", [SWORD], [300], [6], null);
  await observed(1);

  const commodities = await getMarketTotals({ regionId: REGION, market: "commodity" });
  expect(commodities.points).toEqual([
    // Nobody pays 10 billion gold.
    { day: day(3), value: 2_000, units: 30, items: 2, traded: 400 },
    { day: day(2), value: 2_000, units: 30, items: 2, traded: 500 },
    { day: day(1), value: 3_000, units: 30, items: 2, traded: 300 },
  ]);
  expect(commodities.types).toMatchObject([{ category: "Tradeskill", value: 3_000, traded: 400, change7d: null, spark: [2_000, 2_000, 3_000] }]);

  // Two days ago only commodities were recorded, and yesterday's gear sales are not known yet.
  const all = await getMarketTotals({ regionId: REGION });
  expect(all.points).toEqual([
    { day: day(3), value: 3_800, units: 36, items: 3, traded: 1_000 },
    { day: day(1), value: 4_800, units: 36, items: 3, traded: null },
  ]);
  expect(all.types.map((type) => [type.category, type.value, type.spark])).toEqual([["Tradeskill", 3_000, [2_000, null, 3_000]], ["Weapon", 1_800, [1_800, null, 1_800]]]);

  const herbs = await getMarketTotals({ regionId: REGION, market: "commodity", category: "Tradeskill", subcategory: "Herb" });
  expect(herbs.points.map((point) => point.value)).toEqual([1_000, 1_000, 2_000]);
  expect(herbs.types.map((type) => type.subcategory)).toEqual([undefined, "Herb", "Metal & Stone"]);
  expect((await getMarketTotals({ regionId: REGION, market: "commodity", rarity: 2 })).points.map((point) => point.value)).toEqual([1_000, 1_000, 1_000]);

  // A newer price update is picked up.
  await sql`UPDATE market_days SET prices = ${[400, 50]} WHERE region_id = ${REGION} AND market = 'commodity' AND day = ${day(1)}`;
  await observed(2);
  expect((await getMarketTotals({ regionId: REGION, market: "commodity" })).points.at(-1)!.value).toBe(5_000);
});

test("the record starts once all items were recorded", () => {
  expect(comparableDays([{ items: 600 }, { items: 610 }, { items: 11_000 }, { items: 9_000 }, { items: 11_500 }])).toHaveLength(3);
  expect(comparableDays([{ items: 100 }, { items: 150 }])).toHaveLength(2);
  expect(comparableDays([])).toEqual([]);
});

test("an item without prices of its own shows its daily figures", async () => {
  const old = "2001-01-01";
  await sql`INSERT INTO market_days (region_id, day, market, samples, item_ids, prices, quantities) VALUES ('eu', ${old}, 'realm', 24, ${[HERB, SWORD]}, ${[1, 300]}, ${[1, 6.4]})`;
  try {
    const history = async (query: string) => (await app.request(`/api/items/${SWORD}/prices?type=realm&${query}`)).json();
    expect(await history("range=all")).toMatchObject([{ min_price: 300, avg_price: null, total_quantity: 6, resolution: "daily" }]);
    expect(await history("range=30d")).toEqual([]);
  } finally {
    await sql`DELETE FROM market_days WHERE region_id = 'eu' AND day = ${old}`;
  }
});

test("an unknown market or rarity is refused", async () => {
  expect((await app.request("/api/market/totals?type=pets")).status).toBe(400);
  expect((await app.request("/api/market/totals?rarity=epic")).status).toBe(400);
  expect((await app.request("/api/market/totals?type=commodity")).status).toBe(200);
});
