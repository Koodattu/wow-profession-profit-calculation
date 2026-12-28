import "./support/local-env";
import { afterAll, beforeAll, expect, test } from "bun:test";

// The game is read when modules load, so everything below is imported after this line.
process.env.GAME = "forever";
const { default: app } = await import("../src/app");
const { sql } = await import("../src/db");
const { createAuctionRefreshModule } = await import("../src/services/auction-refresh");
const { saveOutcomes } = await import("../src/services/listing-recorder");
const { syncConnectedRealms } = await import("../src/services/realm-sync");

const REGION = "eu-113";
const HOUSE = 113;
const HERB = 1_900_092_001;
const GLOVES = 14_333;
const [WHALE, OWL] = [12_719, 12_691];
const HOUR = 3_600_000;
const start = Math.floor(Date.now() / HOUR) * HOUR - 3 * HOUR;

async function clean() {
  for (const table of ["market_days", "listing_outcomes", "commodity_listings", "auction_clock", "realm_latest", "commodity_latest", "commodity_snapshots", "realm_snapshots", "market_observations", "auction_sync_runs"]) {
    await sql`DELETE FROM ${sql(table)} WHERE region_id = ${REGION}`;
  }
}
beforeAll(async () => {
  await clean();
  await syncConnectedRealms(REGION);
});
afterAll(async () => {
  await clean();
  await sql`DELETE FROM realms WHERE region_id = ${REGION}`;
  await sql`DELETE FROM connected_realms WHERE region_id = ${REGION}`;
  await sql`DELETE FROM regions WHERE id = ${REGION}`;
  await sql`DELETE FROM items WHERE id IN (${HERB}, ${GLOVES})`;
  await sql.end();
});

const herb = (id: number, quantity: number, unit_price: number, time_left = "LONG") => ({ id, item: { id: HERB }, quantity, unit_price, time_left });
const gloves = (id: number, buyout: number, bonus: number, time_left = "LONG") => ({ id, item: { id: GLOVES, bonus_lists: [bonus] }, quantity: 1, buyout, time_left });

/** One hourly picture of the house, read ten minutes after it was taken. */
async function observe(hour: number, commodities: ReturnType<typeof herb>[], gear: ReturnType<typeof gloves>[]) {
  const publishedAt = new Date(start + hour * HOUR);
  const refresh = createAuctionRefreshModule({
    realmHistoryIntervalHours: 1, now: () => new Date(publishedAt.getTime() + 10 * 60_000),
    source: { fetchCommodityAuctions: async () => ({ auctions: commodities, publishedAt }), fetchRealmAuctions: async () => gear },
  });
  await refresh.refreshCommodities(REGION);
  await refresh.refreshRealm(REGION, HOUSE);
  await saveOutcomes(REGION);
}

const outcomes = () => sql`SELECT item_id::int, version, sum(sold)::int AS sold, sum(expired)::int AS expired, sum(cancelled)::int AS cancelled, sum(sold_value)::int AS value
  FROM listing_outcomes WHERE region_id = ${REGION} GROUP BY item_id, version ORDER BY item_id, version`;

test("listings that end between two refreshes are counted once as sold, expired or cancelled", async () => {
  // The newest ID of each hour dates the others: 1,000 at the start, 2,000 an hour later.
  await observe(0, [herb(900, 20, 50), herb(901, 5, 40, "SHORT"), herb(1_000, 10, 90)], [gloves(910, 3_000, WHALE), gloves(1_001, 9_000, OWL)]);
  expect(await outcomes()).toHaveLength(0);
  const second = [[herb(900, 12, 50), herb(2_000, 10, 95)], [gloves(1_001, 9_000, OWL), gloves(1_990, 5_000, WHALE)]] as const;
  await observe(1, [...second[0]], [...second[1]]);
  const expected = [
    { item_id: GLOVES, version: WHALE, sold: 1, expired: 0, cancelled: 0, value: 3_000 },
    // 8 bought, 5 ran out, 10 withdrawn while a cheaper listing was still up.
    { item_id: HERB, version: 0, sold: 8, expired: 5, cancelled: 10, value: 400 },
  ];
  expect([...await outcomes()]).toEqual(expected);
  // What is listed now, by price.
  const depth = await (await app.request(`/api/items/depth?region=${REGION}&ids=${HERB},${GLOVES}`)).json() as { items: Record<string, unknown> };
  expect(depth.items).toEqual({ [HERB]: { levels: [[50, 12], [95, 10]], listed: 22 } });
  // The same picture read again is not a new hour.
  await observe(1, [...second[0]], [...second[1]]);
  expect([...await outcomes()]).toEqual(expected);
}, 30_000);

test("nothing is said about sales before two whole days of them", async () => {
  await sql`DELETE FROM listing_outcomes WHERE region_id = 'eu-110'`;
  const response = await app.request("/api/market/gear-flips?region=eu-110");
  expect(await response.json()).toMatchObject({ days: 0, flips: [], endings: [] });
});

test("gear below its usual sale price is a flip, and endings are compared", async () => {
  await sql`DELETE FROM listing_outcomes WHERE region_id = ${REGION}`;
  const days = [5, 4, 3, 2].map((ago) => new Date(Date.now() - ago * 24 * HOUR).toISOString().slice(0, 10));
  for (const day of days) {
    await sql`INSERT INTO listing_outcomes (region_id, item_id, version, day, sold, expired, cancelled, sold_value, sold_hours, sold_aged) VALUES
      (${REGION}, ${GLOVES}, ${WHALE}, ${day}, 9, 2, 1, 90000, 36, 9), (${REGION}, ${GLOVES}, ${OWL}, ${day}, 1, 10, 1, 9000, 5, 1)`;
  }
  // The Whale sells for 10,000. The cheapest costs 5,000 and the next 8,000.
  await observe(2, [herb(3_000, 1, 95)], [gloves(1_001, 8_900, OWL), gloves(1_990, 5_000, WHALE), gloves(2_100, 8_000, WHALE)]);
  const response = await app.request(`/api/market/gear-flips?region=${REGION}`);
  expect(response.status).toBe(200);
  const { flips, endings } = await response.json() as { flips: ({ worth: number; sellRate: number } & Record<string, unknown>)[]; endings: { suffix: string; levels: ({ factor: number; sellRate: number; sold: number; price: number } | null)[] }[] };
  // 8,000 leaves 7,600 after the cut.
  expect(flips).toHaveLength(1);
  expect(flips[0]).toMatchObject({ suffix: "of the Whale", buyPrice: 5_000, sellPrice: 8_000, competing: 1, profit: 2_600, own: 36, similar: 36 });
  expect(flips[0]!.worth).toBeWithin(9_500, 10_500);
  expect(flips[0]!.sellRate).toBeWithin(0.4, 0.75);
  const whale = endings.find(({ suffix }) => suffix === "of the Whale")!.levels[0]!;
  const owl = endings.find(({ suffix }) => suffix === "of the Owl")!.levels[0]!;
  expect(whale).toMatchObject({ sold: 36, sellRate: 0.75, price: 10_000 });
  expect(owl).toMatchObject({ sold: 4, price: 9_000 });
  expect(whale.factor).toBeGreaterThan(owl.factor);

  const variants = await (await app.request(`/api/items/${GLOVES}/variants?region=${REGION}`)).json() as { variants: { suffix: string; sales: { sellRate: number } }[] };
  expect(Object.fromEntries(variants.variants.map((variant) => [variant.suffix, variant.sales.sellRate]))).toEqual({ "of the Whale": 0.75, "of the Owl": 3 / 36 });
  const listed = await (await app.request(`/api/items?region=${REGION}&connectedRealmId=${HOUSE}&ids=${GLOVES}&sort=sellrate-desc`)).json() as { items: { sales: { sellRate: number } }[] };
  expect(listed.items[0]!.sales.sellRate).toBeCloseTo(30 / 72);
}, 30_000);
