import "./support/local-env";
import { afterAll, beforeAll, expect, test } from "bun:test";
import app from "../src/app";
import { sql } from "../src/db";

const first = 1900110001;
const [steady, cheap, rising, thin, realmItem] = [first, first + 1, first + 2, first + 3, first + 4];
const itemIds = [steady, cheap, rising, thin, realmItem];
const realmIds = Array.from({ length: 22 }, (_, index) => 1900110100 + index);
const [home, bargain] = realmIds as [number, number];
const RECIPE = 1900110201;
const PROFESSION = 1900110202;
let variantId: number;
// The seeded market keeps its own observation once this suite is done.
const [seeded] = await sql`SELECT sync_run_id, observed_at::text FROM market_observations WHERE region_id = 'eu' AND connected_realm_id = 0`;

interface Row { item: { id: number }; stats?: { price: number; typical: number; change7d: number; movedPerDay: number; steady: boolean } }

async function get<T>(path: string): Promise<T> {
  const response = await app.request(path);
  expect(response.status).toBe(200);
  return response.json() as Promise<T>;
}

beforeAll(async () => {
  for (const id of itemIds) {
    await sql`INSERT INTO items (id, name, market_type, is_reagent, is_crafted_output) VALUES (${id}, ${`Insight fixture ${id}`}, ${id === realmItem ? "realm" : "commodity"}, ${id !== realmItem}, ${id === realmItem})`;
    await sql`INSERT INTO item_expansions (item_id, expansion) VALUES (${id}, 12)`;
  }
  // Hourly history of 20 days. Every hour 100 units leave and midnight restocks.
  // The rising item cost half as much until three days ago; the thin one never moves.
  for (const id of [steady, cheap, rising, thin]) {
    await sql`INSERT INTO commodity_snapshots (region_id, item_id, snapshot_time, min_price, avg_price, median_price, max_price, total_quantity)
      SELECT 'eu', ${id}, hour, price, price, price, price, 5000 - ${id === thin ? 0 : 100}::int * extract(hour FROM hour AT TIME ZONE 'UTC')::int
      FROM (SELECT hour, CASE WHEN ${id === rising} AND hour < now() - interval '3 days' THEN 500000 ELSE 1000000 END AS price
        FROM generate_series(date_trunc('hour', now()) - interval '20 days', date_trunc('hour', now()), interval '1 hour') hour) hours`;
    const price = id === cheap ? 600_000 : 1_000_000;
    await sql`INSERT INTO commodity_latest
      (region_id, item_id, sync_run_id, observed_at, min_price, avg_price, median_price, max_price, total_quantity, num_auctions, price_p10, price_p25)
      VALUES ('eu', ${id}, 1, now(), ${price}, ${price}, ${price}, ${price}, 4000, 40, ${price}, ${price})`;
  }
  const [variant] = await sql`INSERT INTO realm_variants (variant_key, bonus_lists, modifiers) VALUES ('insight-fixture', '[]', '[]') RETURNING id`;
  variantId = Number(variant!.id);
  for (const realmId of realmIds) {
    const price = realmId === bargain ? 10_000_000 : realmId === home ? 40_000_000 : 50_000_000;
    await sql`INSERT INTO realm_latest
      (region_id, connected_realm_id, item_id, variant_id, sync_run_id, observed_at, min_buyout, avg_buyout, median_buyout, max_buyout, total_quantity, num_auctions)
      VALUES ('eu', ${realmId}, ${realmItem}, ${variantId}, 1, now(), ${price}, ${price}, ${price}, ${price}, 1, 1)`;
  }
  await sql`INSERT INTO professions (id, name) VALUES (${PROFESSION}, 'Insight fixture')`;
  await sql`INSERT INTO recipes (id, name, profession_id, output_item_id, quality_tier_type) VALUES (${RECIPE}, 'Insight craft', ${PROFESSION}, ${realmItem}, 'none')`;
  const [slot] = await sql`INSERT INTO recipe_reagent_slots (recipe_id, slot_index, reagent_type, quantity, required) VALUES (${RECIPE}, 1, 1, 2, true) RETURNING id`;
  await sql`INSERT INTO recipe_reagent_slot_options (slot_id, option_index, item_id, reagent_name) VALUES (${slot!.id}, 1, ${steady}, 'Insight reagent')`;
  await sql`INSERT INTO market_observations (region_id, connected_realm_id, sync_run_id, observed_at) VALUES ('eu', 0, 1900110001, now())
    ON CONFLICT (region_id, connected_realm_id) DO UPDATE SET sync_run_id = excluded.sync_run_id, observed_at = excluded.observed_at`;
});

afterAll(async () => {
  await sql`DELETE FROM market_observations WHERE sync_run_id = 1900110001`;
  if (seeded) await sql`INSERT INTO market_observations (region_id, connected_realm_id, sync_run_id, observed_at) VALUES ('eu', 0, ${seeded.sync_run_id}, ${seeded.observed_at})`;
  await sql`DELETE FROM recipe_reagent_slot_options WHERE item_id = ${steady}`;
  await sql`DELETE FROM recipe_reagent_slots WHERE recipe_id = ${RECIPE}`;
  await sql`DELETE FROM recipes WHERE id = ${RECIPE}`;
  await sql`DELETE FROM professions WHERE id = ${PROFESSION}`;
  await sql`DELETE FROM realm_latest WHERE item_id IN ${sql(itemIds)}`;
  await sql`DELETE FROM realm_variants WHERE id = ${variantId}`;
  await sql`DELETE FROM commodity_latest WHERE item_id IN ${sql(itemIds)}`;
  await sql`DELETE FROM commodity_snapshots WHERE item_id IN ${sql(itemIds)}`;
  await sql`DELETE FROM item_expansions WHERE item_id IN ${sql(itemIds)}`;
  await sql`DELETE FROM items WHERE id IN ${sql(itemIds)}`;
  await sql.end();
});

test("statistics follow recorded history and leave items nobody trades out of the lists", async () => {
  const overview = await get<{ movers: { week: { up: Row[]; down: Row[] } }; dips: Row[] }>("/api/market/overview");
  const up = overview.movers.week.up.find((row) => row.item.id === rising)!;
  expect(up.stats).toMatchObject({ price: 1_000_000, change7d: 1, steady: true });
  expect(up.stats!.movedPerDay).toBeCloseTo(2400, 0); // 100 an hour
  const listed = [...overview.movers.week.up, ...overview.movers.week.down, ...overview.dips].map((row) => row.item.id);
  expect(listed).not.toContain(thin);
  expect(overview.dips.map((row) => row.item.id)).toEqual([cheap]);
});

test("a dip is valued after the auction cut and against a tenth of the daily sales", async () => {
  const { dips } = await get<{ dips: { rows: Array<Row & { buyPrice: number; sellPrice: number; profitPerUnit: number; units: number }> } }>("/api/market/dips");
  expect(dips.rows.find((row) => row.item.id === cheap)).toMatchObject({ buyPrice: 600_000, sellPrice: 1_000_000, profitPerUnit: 350_000, units: 240 });
});

test("the market can be sorted by statistics, limited to traded items and asked for exact items", async () => {
  const ids = async (query: string) => (await get<{ items: { id: number }[] }>(`/api/items?${query}`)).items.map((item) => item.id);
  const search = "search=Insight%20fixture&type=commodity";
  expect((await ids(`${search}&sort=week-desc`))[0]).toBe(rising);
  expect((await ids(`${search}&sort=usual-asc`))[0]).toBe(cheap);
  expect((await ids(`${search}&traded=true`)).sort()).toEqual([steady, cheap, rising]);
  expect((await ids(`ids=${realmItem},${steady}&sort=name-asc`))).toEqual([steady, realmItem]);
  expect((await app.request("/api/items?ids=1,x")).status).toBe(400);
});

test("realm flips compare one exact version, respect the budget and never assume a price above the local listing", async () => {
  type Flip = { item: { id: number }; buyRealmId: number; buyPrice: number; sellRealmId: number | null; sellPrice: number; profit: number };
  const flips = async (query: string) => (await get<{ rows: Flip[] }>(`/api/market/realm-flips?${query}`)).rows.filter((flip) => flip.item.id === realmItem);
  // Sold at the home realm's own 40m, not the 50m asked elsewhere, minus 5%.
  expect(await flips(`connectedRealmId=${home}`)).toEqual([expect.objectContaining({ buyRealmId: bargain, buyPrice: 10_000_000, sellRealmId: home, sellPrice: 40_000_000, profit: 28_000_000 })]);
  expect(await flips(`connectedRealmId=${home}&budget=9999999`)).toEqual([]);
  expect(await flips(`connectedRealmId=${bargain}`)).toEqual([]); // already the cheapest place
  expect(await flips(`connectedRealmId=${bargain}&direction=from`)).toEqual([expect.objectContaining({ buyRealmId: bargain, sellRealmId: null, sellPrice: 50_000_000, profit: 37_500_000 })]);
  for (const query of ["", `connectedRealmId=${home}&direction=sideways`, `connectedRealmId=${home}&budget=-1`, `connectedRealmId=${home}&kind=mounts`]) {
    expect((await app.request(`/api/market/realm-flips?${query}`)).status).toBe(400);
  }
});

test("best crafts use the chosen realm's price after the cut, and the item page links both ways", async () => {
  type Craft = { recipeId: number; cost: number; revenue: number; netProfit: number; soldPerDay: number | null };
  const crafts = await get<Craft[]>(`/api/crafting/best?connectedRealmId=${home}`);
  expect(crafts.find((craft) => craft.recipeId === RECIPE)).toMatchObject({ cost: 2_000_000, revenue: 40_000_000, netProfit: 36_000_000, soldPerDay: null });
  expect((await app.request("/api/crafting/best")).status).toBe(400);
  const material = await get<{ usedIn: { recipeId: number }[]; craftedBy: unknown[] }>(`/api/items/${steady}/insights`);
  expect(material.usedIn.map((recipe) => recipe.recipeId)).toEqual([RECIPE]);
  expect(material.craftedBy).toEqual([]);
  const product = await get<{ craftedBy: { recipeId: number }[] }>(`/api/items/${realmItem}/insights`);
  expect(product.craftedBy.map((recipe) => recipe.recipeId)).toEqual([RECIPE]);
});

test("market timing answers for one sector and rejects unknown ones", async () => {
  expect(await get<{ days: number }>("/api/market/timing")).toMatchObject({ days: expect.any(Number) });
  expect((await app.request("/api/market/timing?sector=fish")).status).toBe(400);
});
