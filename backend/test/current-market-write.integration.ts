import { afterAll, describe, expect, test } from "bun:test";
import { sql as query } from "drizzle-orm";
import { db, sql } from "../src/db";
import { commodityLatest, realmLatest, realmVariants, regions } from "../src/db/schema";
import { normalizeRealmVariant } from "../src/services/auction-aggregation";
import { createAuctionRefreshModule, type CommodityAuctionInput, type RealmAuctionInput } from "../src/services/auction-refresh";
import { getCurrentItemMarkets, getCurrentRealmComparison } from "../src/services/current-market";
import { writeCurrentMarket } from "../src/services/current-market-write";
import { unpackRealmListings, type RealmMarketInput } from "../src/services/realm-variant-storage";
import { pruneUnusedRealmVariants } from "../src/services/price-maintenance";

const region = "writetest";
const item = 2_100_002_000;
async function clean() {
  for (const table of ["commodity_snapshots", "realm_snapshots", "commodity_latest", "realm_latest", "auction_sync_runs"]) {
    await sql.unsafe(`DELETE FROM ${table} WHERE region_id = $1`, [region]);
  }
  await sql`DELETE FROM regions WHERE id = ${region}`;
  await sql`DELETE FROM items WHERE id BETWEEN ${item} AND ${item + 3}`;
}
afterAll(async () => { await clean(); await sql.end(); });

describe.serial("incremental current market", () => {
  test.each([false, true])("concurrent realms restore retired variants without a deadlock (new variant: %s)", async (includeNewVariant) => {
    await clean();
    await db.insert(regions).values({ id: region, name: "Write test", apiHost: "invalid.local", oauthHost: "invalid.local" });
    await sql`INSERT INTO items(id,name) VALUES (${item},'Concurrent variant fixture')`;
    const variants = [1, 2, 3].map((suffix) => normalizeRealmVariant({ bonus_lists: [item, suffix] }))
      .sort((a, b) => a.key.localeCompare(b.key));
    // Both heap and incoming order oppose the canonical lock order. The third
    // variant is new, exercising discovery alongside returning definitions.
    await db.insert(realmVariants).values(variants.slice(0, 2).reverse().map(({ key, ...variant }) => ({
      ...variant, variantKey: key, unreferencedAt: new Date("2026-09-01T00:00:00Z"),
    })));
    const original = [...await sql`SELECT id,variant_key FROM realm_variants WHERE variant_key IN (${variants[0]!.key},${variants[1]!.key}) ORDER BY variant_key`];
    const sequenceBefore = [...await sql`SELECT last_value FROM realm_variants_id_seq`];
    const incoming = variants.slice(0, includeNewVariant ? 3 : 2);
    const observedAt = new Date();
    const rows = (realmId: number): RealmMarketInput[] => incoming.toReversed().map(({ key, ...variant }, index) => ({
      ...variant, variantKey: key, regionId: region, connectedRealmId: realmId, itemId: item,
      syncRunId: realmId, observedAt, minBuyout: 100, avgBuyout: 100, medianBuyout: 100,
      maxBuyout: 100, totalQuantity: 1, numAuctions: 1, totalValue: "100",
      listings: [{ id: String(realmId * 10 + index), buyout: 100, quantity: 1, bid: null, timeLeft: "LONG" }],
    }));
    const locked = Promise.withResolvers<number>();
    const publish = Promise.withResolvers<void>();
    const waiting = Promise.withResolvers<number>();
    const first = db.transaction(async (tx) => {
      await tx.execute(query`SET LOCAL statement_timeout = '8s'`);
      await tx.execute(query`SELECT id FROM realm_variants WHERE variant_key=${variants[0]!.key} FOR NO KEY UPDATE`);
      const [connection] = await tx.execute(query`SELECT pg_backend_pid() AS pid`);
      locked.resolve(Number(connection!.pid));
      await publish.promise;
      await writeCurrentMarket(tx, realmLatest, rows(123), region, 123, 123, observedAt);
    });
    const second = (async () => {
      await locked.promise;
      await db.transaction(async (tx) => {
        await tx.execute(query`SET LOCAL statement_timeout = '8s'`);
        // Exercise the legal sequential/nested-loop plan that previously locked
        // returning definitions in heap/input order instead of variant-key order.
        await tx.execute(query`SET LOCAL enable_hashjoin = off`);
        await tx.execute(query`SET LOCAL enable_mergejoin = off`);
        await tx.execute(query`SET LOCAL enable_indexscan = off`);
        await tx.execute(query`SET LOCAL enable_bitmapscan = off`);
        const [connection] = await tx.execute(query`SELECT pg_backend_pid() AS pid`);
        waiting.resolve(Number(connection!.pid));
        await writeCurrentMarket(tx, realmLatest, rows(124), region, 124, 124, observedAt);
      });
    })();
    const completed = Promise.allSettled([first, second]);
    try {
      const [holderPid, waiterPid] = await Promise.all([locked.promise, waiting.promise]);
      let blocked = false;
      const deadline = Date.now() + 4_000;
      while (!blocked && Date.now() < deadline) {
        const [state] = await sql`SELECT ${holderPid} = ANY(pg_blocking_pids(${waiterPid})) AS blocked`;
        blocked = Boolean(state?.blocked);
        if (!blocked) await Bun.sleep(10);
      }
      expect(blocked).toBe(true);
      publish.resolve();
      expect(await completed).toEqual([{ status: "fulfilled", value: undefined }, { status: "fulfilled", value: undefined }]);
      expect([...await sql`SELECT id,variant_key FROM realm_variants WHERE variant_key IN (${variants[0]!.key},${variants[1]!.key}) ORDER BY variant_key`]).toEqual(original);
      expect((await sql`SELECT count(*)::int AS n FROM realm_variants WHERE variant_key IN (${variants[0]!.key},${variants[1]!.key},${variants[2]!.key}) AND unreferenced_at IS NULL`)[0]?.n).toBe(incoming.length);
      if (!includeNewVariant) expect([...await sql`SELECT last_value FROM realm_variants_id_seq`]).toEqual(sequenceBefore);
      for (const realmId of [123, 124]) {
        const stored = await sql`SELECT listings FROM realm_latest WHERE region_id=${region} AND connected_realm_id=${realmId}`;
        expect(stored).toHaveLength(incoming.length);
        expect(stored.flatMap((row) => unpackRealmListings(row.listings)).sort((a, b) => a.id.localeCompare(b.id)))
          .toEqual(rows(realmId).flatMap((row) => row.listings!).sort((a, b) => a.id.localeCompare(b.id)));
      }
    } finally {
      publish.resolve();
      await completed;
      await clean();
      await sql`DELETE FROM realm_variants WHERE variant_key IN (${variants[0]!.key},${variants[1]!.key},${variants[2]!.key})`;
    }
  }, 15_000);

  test("variant retirement preserves live listings, waits 30 days, and resets when a version returns", async () => {
    await clean();
    await db.insert(regions).values({ id: region, name: "Write test", apiHost: "invalid.local", oauthHost: "invalid.local" });
    let auctions: RealmAuctionInput[] = [{ id: 42, item: { id: item, bonus_lists: [2100002000] }, buyout: 100, quantity: 1 }];
    const refresh = createAuctionRefreshModule({ realmHistoryIntervalHours: 1, source: {
      fetchCommodityAuctions: async () => ({ auctions: [] }), fetchRealmAuctions: async () => auctions,
    } });
    await refresh.refreshRealm(region, 123, new Set());
    const [original] = await sql`SELECT v.id,v.variant_key FROM realm_variants v JOIN realm_latest l ON l.variant_id=v.id WHERE l.region_id=${region}`;
    const stamp = async () => {
      const value = (await sql`SELECT unreferenced_at FROM realm_variants WHERE id=${original!.id}`)[0]?.unreferenced_at;
      return value == null ? value : new Date(value);
    };
    try {
      await sql`UPDATE realm_variants SET unreferenced_at='2080-01-01' WHERE id=${original!.id}`;
      await pruneUnusedRealmVariants(new Date("2090-01-01T00:00:00Z"));
      expect(await stamp()).toBeNull();
      const listing = auctions;
      auctions = [];
      await refresh.refreshRealm(region, 123, new Set());
      await pruneUnusedRealmVariants(new Date("2090-01-01T00:00:00Z"));
      expect(await stamp()).toEqual(new Date("2090-01-01T00:00:00Z"));
      await pruneUnusedRealmVariants(new Date("2090-01-31T00:00:00Z"));
      expect(await stamp()).toEqual(new Date("2090-01-01T00:00:00Z"));
      auctions = listing;
      await refresh.refreshRealm(region, 123, new Set());
      expect(await stamp()).toBeNull();
      expect((await sql`SELECT variant_id FROM realm_latest WHERE region_id=${region}`)[0]?.variant_id).toBe(original!.id);
      auctions = [];
      await refresh.refreshRealm(region, 123, new Set());
      await pruneUnusedRealmVariants(new Date("2090-02-01T00:00:00Z"));
      await pruneUnusedRealmVariants(new Date("2090-03-01T00:00:00Z"));
      expect(await stamp()).toEqual(new Date("2090-02-01T00:00:00Z"));
      await pruneUnusedRealmVariants(new Date("2090-03-05T00:00:00Z"));
      expect(await stamp()).toBeUndefined();
      auctions = listing;
      await refresh.refreshRealm(region, 123, new Set());
      const [returned] = await sql`SELECT v.id,v.variant_key,l.listings FROM realm_variants v JOIN realm_latest l ON l.variant_id=v.id WHERE l.region_id=${region}`;
      expect(returned!.id).not.toBe(original!.id);
      expect(returned!.variant_key).toBe(original!.variant_key);
      expect(unpackRealmListings(returned!.listings)).toEqual([{ id: "42", buyout: 100, quantity: 1, bid: null, timeLeft: null }]);
    } finally {
      await clean();
      await sql`DELETE FROM realm_variants WHERE variant_key=${original!.variant_key}`;
    }
  });

  test("variant cleanup skips a transaction publishing current realm listings", async () => {
    await clean();
    await db.insert(regions).values({ id: region, name: "Write test", apiHost: "invalid.local", oauthHost: "invalid.local" });
    let published!: () => void;
    const ready = new Promise<void>((resolve) => { published = resolve; });
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const writer = db.transaction(async (tx) => {
      await writeCurrentMarket(tx, realmLatest, [], region, 123, 1, new Date());
      published();
      await hold;
    });
    try {
      await ready;
      expect(await pruneUnusedRealmVariants()).toEqual({ marked: 0, deleted: 0, skipped: true });
    } finally {
      release();
      await writer;
    }
    expect((await pruneUnusedRealmVariants()).skipped).toBe(false);
  });

  test("unchanged content avoids heap rewrites while quotes and weighted history stay fresh", async () => {
    await clean();
    await db.insert(regions).values({ id: region, name: "Write test", apiHost: "invalid.local", oauthHost: "invalid.local" });
    let now = new Date("2026-09-10T10:00:00Z");
    let commodities: CommodityAuctionInput[] = [{ item: { id: item }, quantity: 3, unit_price: 100 }];
    let auctions: RealmAuctionInput[] = [
      { id: 2, item: { id: item + 1, bonus_lists: [2, 1] }, buyout: 101, quantity: 3, time_left: "LONG" },
      { id: 1, item: { id: item + 1, bonus_lists: [1, 2] }, buyout: 200, quantity: 2, time_left: "LONG" },
    ];
    const refresh = createAuctionRefreshModule({ realmHistoryIntervalHours: 1, now: () => now, source: {
      fetchCommodityAuctions: async () => ({ auctions: commodities }), fetchRealmAuctions: async () => auctions,
    } });
    await refresh.refreshCommodities(region);
    await refresh.refreshRealm(region, 123, new Set([item + 1]));
    await refresh.refreshRealm(region, 124, new Set());
    const commodityBefore = [...await sql`SELECT xmin::text, ctid::text FROM commodity_latest WHERE region_id=${region}`];
    const realmBefore = [...await sql`SELECT xmin::text, ctid::text FROM realm_latest WHERE region_id=${region} AND connected_realm_id=123`];
    const catalogBefore = [...await sql`SELECT id,xmin::text FROM items WHERE id IN (${item},${item + 1}) ORDER BY id`];
    expect((await sql`SELECT count(DISTINCT variant_id)::int AS n FROM realm_latest WHERE region_id=${region}`)[0]?.n).toBe(1);
    const sequenceBefore = [...await sql`SELECT last_value FROM realm_variants_id_seq`];
    now = new Date("2026-09-10T11:00:00Z");
    auctions.reverse();
    await refresh.refreshCommodities(region);
    await refresh.refreshRealm(region, 123, new Set([item + 1]));
    expect([...await sql`SELECT xmin::text, ctid::text FROM commodity_latest WHERE region_id=${region}`]).toEqual(commodityBefore);
    expect([...await sql`SELECT xmin::text, ctid::text FROM realm_latest WHERE region_id=${region} AND connected_realm_id=123`]).toEqual(realmBefore);
    expect([...await sql`SELECT id,xmin::text FROM items WHERE id IN (${item},${item + 1}) ORDER BY id`]).toEqual(catalogBefore);
    expect([...await sql`SELECT last_value FROM realm_variants_id_seq`]).toEqual(sequenceBefore);
    const quotes = await getCurrentItemMarkets(region, [item, item + 1], 123);
    expect(quotes.get(item)?.currentQuote?.observedAt).toEqual(now);
    expect(quotes.get(item + 1)?.currentQuote).toMatchObject({ observedAt: now, avgPrice: 60, totalQuantity: 5 });
    expect(quotes.get(item + 1)?.euRealmBenchmark?.observedAt).toEqual(now);
    const realms = await getCurrentRealmComparison(region, item + 1);
    expect(realms.find((row) => row.connectedRealmId === 123)?.quote.observedAt).toEqual(now);
    expect(realms.find((row) => row.connectedRealmId === 124)?.quote.observedAt).toEqual(new Date("2026-09-10T10:00:00Z"));
    expect([...await sql`SELECT total_value::text FROM realm_snapshots WHERE region_id=${region} ORDER BY snapshot_time`]).toEqual([{ total_value: "301" }, { total_value: "301" }]);
    expect((await sql`SELECT count(*)::int AS n FROM commodity_snapshots WHERE region_id=${region}`)[0]?.n).toBe(2);

    // Listing time/bid changes must publish even when aggregate prices are equal.
    auctions[0]!.time_left = "SHORT";
    auctions[0]!.bid = 80;
    now = new Date("2026-09-10T11:10:00Z");
    await refresh.refreshRealm(region, 123, new Set());
    const changed = await sql`SELECT listings FROM realm_latest WHERE region_id=${region} AND connected_realm_id=123`;
    expect(unpackRealmListings(changed[0]!.listings)[0]).toMatchObject({ id: "1", bid: 80, timeLeft: "SHORT" });

    auctions = [{ id: 3, item: { id: item + 2 }, buyout: Number.MAX_SAFE_INTEGER, quantity: 2 },
      { id: 4, item: { id: item + 2 }, buyout: Number.MAX_SAFE_INTEGER, quantity: 3 }];
    await refresh.refreshRealm(region, 123, new Set());
    expect([...await sql`SELECT item_id,total_value::text FROM realm_latest WHERE region_id=${region} AND connected_realm_id=123`])
      .toEqual([{ item_id: item + 2, total_value: "18014398509481982" }]);
    expect((await sql`SELECT item_id FROM realm_latest WHERE region_id=${region} AND connected_realm_id=124`)[0]?.item_id).toBe(item + 1);
    commodities = [];
    auctions = [];
    await refresh.refreshCommodities(region);
    await refresh.refreshRealm(region, 123, new Set());
    expect((await getCurrentItemMarkets(region, [item, item + 2], 123)).get(item)?.currentQuote).toBeNull();
    expect([...await sql`SELECT item_id FROM realm_latest WHERE region_id=${region} AND connected_realm_id=123`]).toHaveLength(0);
  });

  test("rollback and an older observation cannot replace published content or freshness", async () => {
    await clean();
    await db.insert(regions).values({ id: region, name: "Write test", apiHost: "invalid.local", oauthHost: "invalid.local" });
    await sql`INSERT INTO items(id,name) VALUES (${item},'Rollback fixture')`;
    await db.transaction((tx) => writeCurrentMarket(tx, commodityLatest, [], region, 0, 1, new Date("2026-09-10T11:00:00Z")));
    const before = [...await sql`SELECT * FROM market_observations WHERE region_id=${region} AND connected_realm_id=0`];
    await expect(db.transaction(async (tx) => {
      await writeCurrentMarket(tx, commodityLatest, [{ regionId: region, itemId: item, syncRunId: 999,
        observedAt: new Date("2026-09-10T12:00:00Z"), minPrice: 1, avgPrice: 1, medianPrice: 1, maxPrice: 1,
        totalQuantity: 1, numAuctions: 1, priceP10: 1, priceP25: 1, totalValue: "1" }], region, 0, 999, new Date("2026-09-10T12:00:00Z"));
      throw new Error("fixture commit failure");
    })).rejects.toThrow("fixture commit failure");
    expect([...await sql`SELECT * FROM market_observations WHERE region_id=${region} AND connected_realm_id=0`]).toEqual(before);
    expect([...await sql`SELECT * FROM commodity_latest WHERE region_id=${region}`]).toHaveLength(0);
    await expect(db.transaction((tx) => writeCurrentMarket(tx, commodityLatest, [], region, 0, 1000, new Date("2026-09-10T09:00:00Z"))))
      .rejects.toThrow("newer auction observation");
  });
});
