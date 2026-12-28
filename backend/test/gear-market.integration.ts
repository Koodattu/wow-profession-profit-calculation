import { afterAll, expect, test } from "bun:test";
import { db, sql } from "../src/db";
import { items, regions } from "../src/db/schema";
import itemRoutes from "../src/routes/items";
import { createAuctionRefreshModule, type RealmAuctionInput } from "../src/services/auction-refresh";
import { getGearListings, getGearVariants } from "../src/services/gear-market";
import searchRoutes from "../src/routes/search";

const itemId = 2_147_480_001;
const realmId = 2_147_480_001;
async function clean() {
  await sql`DELETE FROM realm_latest WHERE item_id = ${itemId}`;
  await sql`DELETE FROM market_observations WHERE region_id = 'eu' AND connected_realm_id IN (${realmId}, ${realmId + 1})`;
  await sql`DELETE FROM auction_sync_runs WHERE connected_realm_id IN (${realmId}, ${realmId + 1})`;
  await sql`DELETE FROM items WHERE id = ${itemId}`;
}
afterAll(async () => { await clean(); await sql.end(); });

test("current listings preserve exact quantities, isolate realms and versions, paginate, and survive failed refreshes", async () => {
  await clean();
  await db.insert(regions).values({ id: "eu", name: "Europe", apiHost: "eu.api.blizzard.com", oauthHost: "oauth.battle.net" }).onConflictDoNothing();
  await db.insert(items).values({ id: itemId, name: "Gear listing integration fixture", metadataStatus: "complete" });
  let fail = false;
  let now = new Date("2026-09-10T10:00:00Z");
  let auctions: RealmAuctionInput[] = [
    { id: 9001, item: { id: itemId, bonus_lists: [12849, 13335], modifiers: [{ type: 29, value: 32 }] }, buyout: 101, quantity: 3, bid: 90, time_left: "LONG" },
    ...Array.from({ length: 51 }, (_, index) => ({ id: 10000 + index, item: { id: itemId, bonus_lists: [13335, 12849], modifiers: [{ type: 29, value: 32 }] }, buyout: 200 + index, quantity: 2 })),
    { id: 9002, item: { id: itemId, bonus_lists: [12854, 13335] }, buyout: 1000, quantity: 1 },
    { id: 9003, item: { id: itemId }, bid: 50, quantity: 1 },
  ];
  const refresh = createAuctionRefreshModule({ realmHistoryIntervalHours: 1, now: () => now, source: {
    fetchCommodityAuctions: async () => ({ auctions: [] }), fetchRealmAuctions: async () => { if (fail) throw new Error("fixture unavailable"); return auctions; },
  } });
  await refresh.refreshRealm("eu", realmId, new Set());
  now = new Date("2026-09-10T11:00:00Z");
  await refresh.refreshRealm("eu", realmId, new Set());
  const variants = await getGearVariants(itemId);
  expect(variants.variants[0]?.realms[0]?.observedAt).toEqual(now);
  expect(variants.variants).toHaveLength(2);
  const key = variants.variants.find((variant) => variant.bonusLists.includes(12849))!.key;
  const page1 = await getGearListings(itemId, realmId, key, 1);
  expect(page1.observedAt).toEqual(now);
  expect(page1).toMatchObject({ total: 52, totalPages: 2, detailsAvailable: true });
  expect(page1.listings).toHaveLength(50);
  expect(page1.listings[0]).toEqual({ id: "9001", buyout: 101, quantity: 3, bid: 90, timeLeft: "LONG" });
  expect((await getGearListings(itemId, realmId, key, 2)).listings).toHaveLength(2);
  expect((await getGearListings(itemId, realmId + 1, key, 1)).listings).toHaveLength(0);
  const response = await itemRoutes.request(`/${itemId}/listings?connectedRealmId=${realmId}&variant=${key}`);
  expect(response.status).toBe(200);
  const payload = await response.json() as Awaited<ReturnType<typeof getGearListings>>;
  expect(payload.listings[0]!.buyout).toBe(101);
  fail = true;
  const refreshError = await refresh.refreshRealm("eu", realmId, new Set()).catch((error: unknown) => error);
  expect(refreshError).toBeInstanceOf(Error);
  expect((refreshError as Error).message).toContain("fixture unavailable");
  expect(await getGearListings(itemId, realmId, key, 1)).toEqual(page1);
  fail = false; auctions = [];
  await refresh.refreshRealm("eu", realmId, new Set());
  expect((await getGearVariants(itemId)).variants).toHaveLength(0);
  expect((await getGearListings(itemId, realmId, key, 1)).listings).toHaveLength(0);
});

test("caged pets load one pet at a time", async () => {
  const cageId = 82_800;
  const petRealmId = realmId + 2;
  await db.insert(regions).values({ id: "eu", name: "Europe", apiHost: "eu.api.blizzard.com", oauthHost: "oauth.battle.net" }).onConflictDoNothing();
  await db.insert(items).values({ id: cageId, name: "Pet Cage", metadataStatus: "complete" }).onConflictDoNothing();
  // Species 39 is the Mechanical Squirrel and 40 the Bombay Cat.
  const cage = (id: number, species: number, level: number): RealmAuctionInput => ({ id, buyout: 100 + id, quantity: 1,
    item: { id: cageId, pet_species_id: species, pet_level: level, pet_quality_id: 3, pet_breed_id: 3 } });
  const refresh = createAuctionRefreshModule({ realmHistoryIntervalHours: 1, now: () => new Date("2026-09-10T10:00:00Z"), source: {
    fetchCommodityAuctions: async () => ({ auctions: [] }), fetchRealmAuctions: async () => [cage(1, 39, 1), cage(2, 39, 25), cage(3, 40, 1)],
  } });
  try {
    await refresh.refreshRealm("eu", petRealmId, new Set());
    const response = await itemRoutes.request(`/${cageId}/variants?pet=mechanical%20squirrel`);
    const { variants } = await response.json() as Awaited<ReturnType<typeof getGearVariants>>;
    expect(variants.map((variant) => [variant.pet?.name, variant.pet?.level]).sort()).toEqual([["Mechanical Squirrel", 1], ["Mechanical Squirrel", 25]]);
    expect((await getGearVariants(cageId, "No such pet")).variants).toEqual([]);
    expect((await getGearVariants(cageId)).variants.filter((variant) => variant.pet)).toHaveLength(3);
    const { pets } = await (await itemRoutes.request(`/pets?connectedRealmId=${petRealmId}`)).json() as { pets: object[] };
    expect(pets).toMatchObject([
      { name: "Bombay Cat", quality: 3, usual: 103, price: 103, listed: 1, realms: 1 }, { name: "Mechanical Squirrel", usual: 101, price: 101, listed: 2, realms: 1 },
    ]);
    expect(await (await searchRoutes.request("/?q=squirrel%20mech")).json()).toMatchObject({ pets: [{ itemId: cageId, name: "Mechanical Squirrel", price: 101 }] });
  } finally {
    await sql`DELETE FROM realm_latest WHERE connected_realm_id = ${petRealmId}`;
    await sql`DELETE FROM market_observations WHERE region_id = 'eu' AND connected_realm_id = ${petRealmId}`;
    await sql`DELETE FROM auction_sync_runs WHERE connected_realm_id = ${petRealmId}`;
  }
});

test("listing endpoints reject invalid identities and pagination", async () => {
  for (const path of ["/0/variants", "/NaN/variants", "/1/listings", "/1/listings?connectedRealmId=1&variant=bad", "/1/listings?connectedRealmId=1&variant=base&page=-1", "/1/listings?connectedRealmId=1&variant=base&page=1.5"]) {
    expect((await itemRoutes.request(path)).status).toBe(400);
  }
});
