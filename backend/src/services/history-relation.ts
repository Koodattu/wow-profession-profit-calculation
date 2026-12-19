import { stat } from "node:fs/promises";
import { and, eq, gte, sql, type SQL } from "drizzle-orm";
import { env } from "../config/env";
import type { db } from "../db";
import { historyFiles } from "../db/schema";
import { historyPath, readHistoryFile, type HistorySource, type HistoryRecord } from "./history-file";
import type { HistoryRow } from "./market-history";

export type HistoryTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Cache complete UTC item days only, never the moving cutoff hour or mutable SQL.
// Charge empty results too. 4,096 full hourly entries hold at most 98,304 points.
const cache = new Map<string, HistoryRow[]>();
function remember(key: string, rows: HistoryRow[]) {
  cache.delete(key);
  cache.set(key, rows);
  if (cache.size > 4096) cache.delete(cache.keys().next().value!);
}

const nullableNumber = (v: HistoryRecord[string] | undefined) => v == null ? null : Number(v);

// Version 1 emits each series in ascending (timestamp, id) order. Last wins
// within an hour, just like the live query, even across a frame boundary.
function project(row: HistoryRecord, source: HistorySource, points: HistoryRow[]) {
  const daily = source === "commodity_daily";
  const price = source === "realm_snapshots" ? "buyout" : "price";
  const time = daily ? String(row.date) : String(row.snapshot_time).slice(0, 13).replace("T", " ") + ":00:00+00";
  const point: HistoryRow = {
    itemId: Number(row.item_id), time,
    min_price: nullableNumber(row["min_" + price]),
    avg_price: nullableNumber(row["avg_" + price]),
    median_price: daily ? null : nullableNumber(row["median_" + price]),
    max_price: nullableNumber(row["max_" + price]),
    total_quantity: nullableNumber(daily ? row.avg_quantity : row.total_quantity),
    sample_count: daily ? nullableNumber(row.sample_count) : null,
    average_is_exact: daily ? Boolean(row.average_is_exact) : null,
  };
  if (points.at(-1)?.time === time) points.pop();
  points.push(point);
}

export async function historyRelation(
  tx: HistoryTransaction, source: HistorySource, ids: number[], region: string, cutoff: Date | null, realm?: number,
) {
  const name = sql.identifier(source === "realm_snapshots" ? "realm_history" : source);
  const day = cutoff?.toISOString().slice(0, 10);
  const files = await tx.select({ day: historyFiles.day, digest: historyFiles.digest, rows: historyFiles.rows,
    utc: sql<boolean>`current_setting('TimeZone') IN ('UTC','Etc/UTC','GMT')` })
    .from(historyFiles).where(and(eq(historyFiles.source, source), day ? gte(historyFiles.day, day) : undefined));
  const aggregated = source === "realm_daily" || (source === "realm_snapshots" && realm === undefined);
  const indexed: HistoryRow[] = [];
  const input: HistoryRecord[] = [];
  const pending = new Map<string, Map<number, { key: string; points: HistoryRow[] }>>();

  async function load(entry: typeof files[number]) {
    const file = { ...entry, source };
    const cacheable = entry.utc && (source.endsWith("daily") || entry.day !== day);
    const missing = new Set(ids);
    const series = new Map<number, { key: string; points: HistoryRow[] }>();
    if (cacheable) {
      // Detect missing, replaced or modified files even on cache hits. Misses
      // verify the directory and all selected frame digests before admission.
      const info = await stat(historyPath(env.HISTORY_ARCHIVE_DIR, file), { bigint: true });
      const prefix = [file.digest, file.rows, info.ino, info.size, info.mtimeNs, info.ctimeNs, region, realm].join(":");
      for (const id of ids) {
        const key = prefix + ":" + id;
        const hit = cache.get(key);
        if (hit) {
          remember(key, hit);
          indexed.push(...hit);
          missing.delete(id);
        } else {
          series.set(id, { key, points: [] });
        }
      }
      if (!missing.size) return;
      pending.set(file.day, series);
    }
    for await (const batch of readHistoryFile(env.HISTORY_ARCHIVE_DIR, file, { region, items: missing, realm })) {
      for (const row of batch) {
        if (cacheable && !aggregated) {
          project(row, source, series.get(Number(row.item_id))!.points);
        } else {
          // Keep the database's exact numeric rounding and legacy fallbacks for
          // pooled / weighted rows, partial days and non-UTC SQL sessions.
          if (source === "realm_snapshots") row.history_day = file.day;
          input.push(row);
        }
      }
    }
  }

  return async function query(select: (relation: SQL) => Promise<HistoryRow[]>) {
    const partial: HistoryRow[] = [];
    function decoded() {
      const records = JSON.stringify(input);
      input.length = 0;
      return sql`SELECT * FROM json_populate_recordset(NULL::${name}, ${records}::json)`;
    }
    // A cold pooled chart can span many realms. Aggregate complete UTC days
    // in chunks so the JSON parameter doesn't grow with the full date range.
    // In other time zones an hour may straddle files and must stay together.
    for (let i = 0; i < files.length; i += 4) {
      await Promise.all(files.slice(i, i + 4).map(load));
      if (aggregated && files[i]!.utc && input.length >= 8192) {
        const batch = await select(sql`(${decoded()}) AS ${name}`);
        for (const point of batch) partial.push(point);
      }
    }
    const relation = !input.length ? sql`${name}` : sql`(SELECT * FROM ${name} UNION ALL ${decoded()}) AS ${name}`;
    const rows = await select(relation);
    for (const point of partial) rows.push(point);
    if (aggregated && pending.size) {
      for (const row of rows) {
        const date = row.time instanceof Date ? row.time.toISOString() : row.time;
        pending.get(date.slice(0, 10))?.get(row.itemId)?.points.push(row);
      }
    }
    for (const series of pending.values()) {
      for (const { key, points } of series.values()) {
        remember(key, points);
        if (!aggregated) indexed.push(...points);
      }
    }
    if (!partial.length && !indexed.length) return rows;
    return rows.concat(indexed).sort((a, b) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0);
  };
}
