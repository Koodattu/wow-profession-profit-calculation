import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { historyColumns, publishHistoryFile, readHistoryFile, scanHistoryFile, sources, type HistoryRecord } from "./history-file";

const directory = await mkdtemp(join(tmpdir(), "copper-scan-test-"));
afterAll(() => rm(directory, { recursive: true, force: true }));

const DAY = "2026-10-03";
const numeric = (value: HistoryRecord[string] | undefined) => (value == null ? NaN : Number(value));

test.each([...sources])("the fast scan of %s agrees with the exact reader", async (source) => {
  const { values, time, daily, realm } = historyColumns(source);
  const rows: HistoryRecord[] = [];
  let id = 0;
  // Prices rise, fall and stay level; a daily quantity is unknown and one price needs several bytes.
  for (const itemId of [11, 12]) for (const realmId of realm ? [1, 2] : [null]) for (let step = 0; step < (daily ? 1 : 4); step++) {
    const row: HistoryRecord = { region_id: "eu", item_id: itemId, [time]: daily ? DAY : `${DAY}T0${step * 2}:00:00.000000Z` };
    if (realmId !== null) row.connected_realm_id = realmId;
    for (const name of values) row[name] = name === "average_is_exact" ? true : String([50, 9_999_999_999, 1, 1][step]! + itemId);
    row.id = String(++id);
    if (daily && itemId === 12) row.avg_quantity = null;
    rows.push(row);
  }
  const { file } = await publishHistoryFile(directory, source, DAY, (async function* () { yield rows; })());

  const exact: unknown[] = [];
  for await (const batch of readHistoryFile(directory, file)) {
    exact.push(...batch.map((row) => [row.item_id, row.connected_realm_id ?? null, row[time], numeric(row[values[1]!]), numeric(row[daily ? "avg_quantity" : "total_quantity"])]));
  }
  const scanned: unknown[] = [];
  for await (const batch of scanHistoryFile(directory, file)) {
    for (const series of batch) series.times.forEach((stamp, index) => scanned.push([series.itemId, series.realmId, stamp, series.price[index], series.quantity[index]]));
  }
  expect(exact).toHaveLength(rows.length);
  expect(scanned).toEqual(exact);
});
