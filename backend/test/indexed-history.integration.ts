import "./support/local-env";
import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = await mkdtemp(join(tmpdir(), "copper-index-test-"));
process.env.HISTORY_ARCHIVE_DIR = directory;
const { sql } = await import("../src/db");
const { default: app } = await import("../src/app");
const { getMarketHistories } = await import("../src/services/market-history");
const { aggregateDailyPrices } = await import("../src/services/price-maintenance");
const { packRealmHistory } = await import("../src/services/realm-history-storage");
const { completeMarketDays } = await import("../src/services/market-days");
const { convertLegacyHistory, restoreHistoryDay, sealHistoryDay, thinHourlyHistory, verifyIndexedHistory } = await import("../src/services/indexed-history");
const { createRecipeHistoryModule } = await import("../src/services/recipe-history");
const { createAuctionRefreshModule } = await import("../src/services/auction-refresh");
const { sources } = await import("../src/services/history-file");

const day = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
const legacyDay = "1999-02-01";
const refreshDay = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
const item = 1999999901;
const batchDay = new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10);
const batchItems = [item + 2, item + 3, item + 4, item + 5, item + 6];
const refreshRegion = "indexed-refresh";
const oldDay = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
const previous = await sql`SELECT last_success_at::text FROM sync_jobs WHERE name='quantity-weighted-rollups'`;

afterAll(async () => {
  await sql`DELETE FROM history_files WHERE day IN (${day}::date,${legacyDay}::date,${refreshDay}::date,${batchDay}::date,${oldDay}::date)`;
  await sql`DELETE FROM market_days WHERE day=${oldDay}::date`;
  for (const table of ["commodity_latest", "commodity_snapshots", "commodity_daily", "auction_sync_runs"]) {
    await sql`DELETE FROM ${sql(table)} WHERE region_id=${refreshRegion}`;
  }
  await sql`DELETE FROM regions WHERE id=${refreshRegion}`;
  await sql`DELETE FROM items WHERE id=${item + 1}`;
  for (const source of [...sources, "realm_history_blocks"]) {
    await sql`DELETE FROM ${sql(source)} WHERE item_id IN ${sql([item, ...batchItems])}`;
  }
  await sql`DELETE FROM items WHERE id IN ${sql([item, ...batchItems])}`;
  if (previous.length) {
    await sql`UPDATE sync_jobs SET last_success_at=${previous[0]!.last_success_at} WHERE name='quantity-weighted-rollups'`;
  } else {
    await sql`DELETE FROM sync_jobs WHERE name='quantity-weighted-rollups'`;
  }
  await sql.end();
  await rm(directory, { recursive: true, force: true });
});

async function request(query: string) {
  const response = await app.request(`/api/items/${item}/prices?${query}`);
  expect(response.status).toBe(200);
  return response.json() as Promise<Record<string, unknown>[]>;
}

async function charts() {
  return Promise.all(["type=commodity&range=7d", "type=commodity&range=all", "type=realm&range=7d",
    "type=realm&range=7d&connectedRealmId=2", "type=realm&range=6m", "type=realm&range=all&connectedRealmId=1"].map(request));
}

const recipe = createRecipeHistoryModule({
  loadMarketHistories: getMarketHistories,
  loadValuation: async () => ({
    recipeId: 1, recipeName: "Fixture", professionId: 1, professionName: "Fixture", qualityTierType: "2rank",
    affectedByMulticraft: false, affectedByResourcefulness: false,
    scenarios: [{
      scenarioKey: "rank:1:1", outputItemId: item, outputItemName: "Output", outputItemQuality: null,
      outputQuantity: 2, outputUnitPrice: null, outputTotalPrice: null, reagentRank: 1, outputRank: 1,
      cost: { reagents: [{ itemId: item, slotIndex: 1, quantity: 3, unitPrice: 0, totalPrice: 0,
        itemName: "Reagent", itemQuality: null, qualityRank: null }], totalCost: 0 }, profit: null,
    }],
  }),
});

test("immutable files preserve mixed charts and fail closed on corrupt data, late writes and incomplete rollups", async () => {
  await sql`INSERT INTO items (id,name) VALUES (${item},'Fixture')`;
  const time = day + "T01:02:03.123456Z";
  await sql`INSERT INTO commodity_snapshots
    (item_id,region_id,snapshot_time,min_price,avg_price,median_price,max_price,price_p10,price_p25,total_quantity,total_value)
    VALUES (${item},'eu',${time},33,33,NULL,33,NULL,33,3,100),
           (${item},'eu',${time},99,99,99,99,90,95,3,300),
           (${item},'eu',now(),50,50,50,50,45,46,9,450)`;
  await sql`INSERT INTO realm_snapshots
    (item_id,region_id,connected_realm_id,snapshot_time,min_buyout,avg_buyout,max_buyout,total_quantity,total_value)
    VALUES (${item},'eu',1,${time},100,100,100,1,NULL),
           (${item},'eu',2,${time},200,200,200,3,600)`;
  await packRealmHistory();
  const missing = await sealHistoryDay("commodity_snapshots", day).catch(e => e);
  expect(missing).toBeInstanceOf(Error);
  expect(missing.message).toContain("coverage is incomplete");
  expect(await verifyIndexedHistory()).toEqual({ files: 0, rows: 0 });
  await sql`DELETE FROM sync_jobs WHERE name='quantity-weighted-rollups'`;
  await aggregateDailyPrices();
  const original = await charts();
  const craft = await recipe.getRecipeHistory(1, "eu", 1, "7d");
  expect(craft.scenarios[0]?.points[0]).toMatchObject({ cost: 297, output: 198 });
  expect(original[0]?.map(x => x.min_price)).toEqual([50, 99]);
  expect(original[2]?.[0]).toMatchObject({ avg_price: 175, total_quantity: 4 });
  expect(original[4]?.[0]).toMatchObject({ average_is_exact: false, sample_count: 2 });
  for (const source of sources) {
    expect(await sealHistoryDay(source, day)).toBeGreaterThan(0);
    expect(await sealHistoryDay(source, day)).toBe(0);
  }
  expect(await verifyIndexedHistory()).toEqual({ files: 4, rows: 7 });
  expect(await readdir(directory)).toHaveLength(4);
  expect(await charts()).toEqual(original);
  // Re-read after the immutable item days have been cached.
  expect(await charts()).toEqual(original);
  expect(await recipe.getRecipeHistory(1, "eu", 1, "7d")).toEqual(craft);
  const late = await sql`INSERT INTO commodity_snapshots (item_id,region_id,snapshot_time,min_price,total_quantity)
    VALUES (${item},'eu',${time},1,1)`.catch(e => e);
  expect(late.message).toContain("sealed day");
  const path = join(directory, (await readdir(directory)).find(f => f.startsWith("commodity_snapshots"))!);
  const good = await readFile(path);
  const bad = Buffer.from(good);
  bad[1] = bad[1]! ^ 1;
  await writeFile(path, bad);
  const error = await getMarketHistories({ regionId: "eu", itemIds: [item], range: "7d", type: "commodity" }).catch(e => e);
  expect(error.message).toContain("checksum");
  expect(await restoreHistoryDay(day).catch(e => e)).toBeInstanceOf(Error);
  await writeFile(path, good);
  expect(await verifyIndexedHistory()).toEqual({ files: 4, rows: 7 });
  expect(await restoreHistoryDay(day)).toBe(7);
  expect(await restoreHistoryDay(day)).toBe(0);
  expect(await charts()).toEqual(original);
  const [restored] = await sql`SELECT price_p10::int,price_p25::int FROM commodity_snapshots
    WHERE item_id=${item} AND snapshot_time=${time} AND min_price=99`;
  expect(restored).toEqual({ price_p10: 90, price_p25: 95 });
}, 30000);

test("legacy conversion validates original bytes, preserves PostgreSQL precision and retries safely", async () => {
  await sql`INSERT INTO items (id,name) VALUES (${item},'Fixture') ON CONFLICT DO NOTHING`;
  const path = join(directory, "fixture.ndjson.gz");
  const value = "9".repeat(40);
  const line = `{"id":9007199254740993,"region_id":"eu","item_id":${item},"snapshot_time":"${legacyDay}T01:00:00.123456Z","min_price":1,"total_quantity":0,"total_value":${value}}\n`;
  const manifest = { version: 1, hashOf: "uncompressed-ndjson", day: legacyDay, table: "commodity_snapshots",
    rows: 1, sha256: createHash("sha256").update(line).digest("hex") };
  await writeFile(path, gzipSync(line));
  // Backfill may seal a summary before its legacy gzip has been converted.
  await sql`INSERT INTO commodity_daily (item_id,region_id,date,min_price,avg_quantity)
    VALUES (${item},'eu',${legacyDay},1,0)`;
  expect(await sealHistoryDay("commodity_daily", legacyDay)).toBe(1);
  const late = await sql`INSERT INTO commodity_snapshots (item_id,region_id,snapshot_time,min_price,total_quantity)
    VALUES (${item},'eu',${legacyDay},1,0)`.catch(e => e);
  expect(late.message).toContain("sealed day");
  await writeFile(path + ".json", JSON.stringify({ ...manifest, rows: 2 }));
  expect(await convertLegacyHistory(path).catch(e => e)).toBeInstanceOf(Error);
  await writeFile(path + ".json", JSON.stringify(manifest));
  expect(await convertLegacyHistory(path)).toBe(1);
  expect(await convertLegacyHistory(path)).toBe(0);
  expect(await restoreHistoryDay(legacyDay)).toBe(2);
  const [restored] = await sql`SELECT total_value::text AS value, median_price, total_quantity::int AS qty
    FROM commodity_snapshots WHERE id=9007199254740993 AND snapshot_time=${legacyDay + "T01:00:00.123456Z"}`;
  expect(restored).toEqual({ value, median_price: null, qty: 0 });
});

test("a refresh survives interrupted publication, concurrent retries and reopening a sealed day", async () => {
  const id = item + 1;
  await sql`INSERT INTO regions(id,name,api_host) VALUES (${refreshRegion},'Refresh fixture','example.invalid')`;
  let time = new Date(refreshDay + "T13:00:00Z");
  let price = 101;
  const refresh = createAuctionRefreshModule({
    now: () => time, realmHistoryIntervalHours: 1,
    source: {
      fetchRealmAuctions: async () => [],
      fetchCommodityAuctions: async () => ({ auctions: [{ item: { id }, unit_price: price, quantity: 3 }] }),
    },
  });
  const prices = async () => (await getMarketHistories({
    regionId: refreshRegion, itemIds: [id], range: "7d", type: "commodity",
  })).get(id)!.map(p => p.min_price);
  await refresh.refreshCommodities(refreshRegion);
  await sql`DELETE FROM sync_jobs WHERE name='quantity-weighted-rollups'`;
  await aggregateDailyPrices();

  // Block only catalog publication. The sealer has already flushed the file
  // and deleted the old rows inside its uncommitted transaction at this point.
  async function waitForWriter(table: string) {
    const until = Date.now() + 3000;
    do {
      const [writer] = await sql`SELECT pid FROM pg_locks WHERE relation=${table}::regclass
        AND mode='RowExclusiveLock' AND NOT granted`;
      if (writer) return;
      await Bun.sleep(10);
    } while (Date.now() < until);
    throw new Error("Writer did not reach " + table);
  }
  await sql.begin(async blocker => {
    await blocker`LOCK TABLE history_files IN SHARE MODE`;
    const interrupted = sealHistoryDay("commodity_snapshots", refreshDay).catch(e => e);
    await waitForWriter("history_files");
    expect(await prices()).toEqual([101]);
    time = new Date(Date.now() - 3_600_000);
    time.setUTCMinutes(10, 0, 0);
    price = 202;
    const concurrent = refresh.refreshCommodities(refreshRegion);
    await waitForWriter("commodity_snapshots");
    expect((await interrupted).code).toBe("55P03");
    expect((await concurrent).historyRowCount).toBe(1);
  });
  expect(await prices()).toEqual([202, 101]);
  const retries = await Promise.all([sealHistoryDay("commodity_snapshots", refreshDay),
    sealHistoryDay("commodity_snapshots", refreshDay)]);
  expect(retries.sort()).toEqual([0, 1]);
  expect(await sealHistoryDay("commodity_daily", refreshDay)).toBe(1);
  expect(await prices()).toEqual([202, 101]);
  price = 303;
  time = new Date(time.getTime() + 1);
  await refresh.refreshCommodities(refreshRegion);
  expect(await prices()).toEqual([303, 101]);
  expect(await restoreHistoryDay(refreshDay)).toBe(2);
  expect(await prices()).toEqual([303, 101]);
  const [all] = await sql`SELECT count(*)::int AS n, sum(total_value)::int AS value
    FROM commodity_snapshots WHERE region_id=${refreshRegion}`;
  expect(all).toEqual({ n: 3, value: 1818 });
}, 30000);

test("large pooled reads combine sealed and live hours, including partially cached batches", async () => {
  for (const id of batchItems) await sql`INSERT INTO items(id,name) VALUES (${id},'Pooled fixture')`;
  await sql`INSERT INTO realm_snapshots
    (item_id,region_id,connected_realm_id,snapshot_time,min_buyout,avg_buyout,max_buyout,total_quantity,total_value)
    SELECT i,'eu',r,${batchDay}::date AT TIME ZONE 'UTC' + h * interval '1 hour',r,r,r,r,r*r
    FROM generate_series(${batchItems[0]!}::int,${batchItems[4]!}::int) i,
      generate_series(1,92) r, generate_series(0,23) h`;
  await sql`INSERT INTO realm_snapshots
    (item_id,region_id,connected_realm_id,snapshot_time,min_buyout,total_quantity)
    VALUES (${batchItems[0]!},'eu',1,now(),123,4)`;
  await sql`DELETE FROM sync_jobs WHERE name='quantity-weighted-rollups'`;
  await aggregateDailyPrices();
  const pooled = (itemIds: number[]) => getMarketHistories({ regionId: "eu", itemIds, range: "7d", type: "realm" });
  const expected = await pooled(batchItems);
  const subset = batchItems.slice(0, 4);
  expect(expected.get(batchItems[0]!)).toHaveLength(25);
  expect(await sealHistoryDay("realm_snapshots", batchDay)).toBe(11040);
  const cold = await pooled(subset);
  for (const id of subset) expect(cold.get(id)).toEqual(expected.get(id));
  expect(await pooled(batchItems)).toEqual(expected);
  expect(await restoreHistoryDay(batchDay)).toBe(11040);
}, 30000);

test("old hourly prices leave a day summary behind and their files go one run later", async () => {
  await sql`INSERT INTO items (id,name) VALUES (${item},'Fixture') ON CONFLICT DO NOTHING`;
  // Hourly supply is only kept for items of the newest expansion.
  await sql`INSERT INTO item_expansions (item_id,expansion) VALUES (${item},12) ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO commodity_snapshots (item_id,region_id,snapshot_time,min_price,avg_price,total_quantity,total_value)
    SELECT ${item},'eu',${oldDay}::date AT TIME ZONE 'UTC' + h * interval '1 hour', 100 + h, 100 + h, 1000 - 10 * h, (100 + h) * (1000 - 10 * h)
    FROM generate_series(0,23) h`;
  await sql`INSERT INTO realm_snapshots (item_id,region_id,connected_realm_id,snapshot_time,min_buyout,avg_buyout,total_quantity,total_value)
    VALUES (${item},'eu',1,${oldDay}::date AT TIME ZONE 'UTC',500,500,1,500)`;
  await sql`DELETE FROM sync_jobs WHERE name='quantity-weighted-rollups'`;
  await aggregateDailyPrices();
  for (const source of sources) await sealHistoryDay(source, oldDay);
  const files = async () => (await readdir(directory)).filter((name) => name.includes(oldDay)).map((name) => name.split("-")[0]!).sort();
  const daily = () => request("type=commodity&range=6m");
  const before = await daily();

  // Hourly prices stay until their day has been summed up.
  await expect(thinHourlyHistory(35)).rejects.toThrow("No daily summary for commodity_snapshots");
  await completeMarketDays();
  // Files that earlier tests left out of the catalog go here.
  expect(await thinHourlyHistory(41)).toMatchObject({ days: 0 });
  expect(await thinHourlyHistory(35)).toMatchObject({ days: 2, deleted: 0 });
  expect(await files()).toEqual([...sources].sort());
  // 10 fewer units every hour are 240 a day. The middle of 100 to 123 is 111.5.
  const [summary] = await sql`SELECT item_ids, prices, quantities, moved, hourly_ids, hourly_quantities FROM market_days WHERE region_id='eu' AND market='commodity' AND day=${oldDay}::date`;
  expect(summary).toMatchObject({ item_ids: [item], prices: [111.5], quantities: [885], moved: [240],
    // The busy hours of the week still need every hour.
    hourly_ids: [item], hourly_quantities: Array.from({ length: 24 }, (_, hour) => 1000 - 10 * hour) });
  expect(await thinHourlyHistory(35)).toMatchObject({ days: 0, deleted: 2 });
  expect(await files()).toEqual(["commodity_daily", "realm_daily"]);
  expect(await daily()).toEqual(before);
}, 30000);
