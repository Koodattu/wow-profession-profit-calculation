import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { and, eq, lt, sql as sqlText } from "drizzle-orm";
import type { TransactionSql } from "postgres";
import { env } from "../config/env";
import { db, sql } from "../db";
import { historyFiles } from "../db/schema";
import { historyColumns, publishHistoryFile, readHistoryFile, sources,
  type HistoryFile, type HistoryRecord, type HistorySource } from "./history-file";
import { checkDailyCoverage } from "./price-history-archive";

function mutableSince(now = new Date()) {
  return new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
}

function dayFilter(tx: TransactionSql, source: HistorySource, day: string) {
  if (source.endsWith("daily")) return tx`date = ${day}::date`;
  return tx`snapshot_time >= ${day}::date AT TIME ZONE 'UTC'
    AND snapshot_time < (${day}::date + 1) AT TIME ZONE 'UTC'`;
}

async function beginDay(tx: TransactionSql) {
  await tx`SET LOCAL lock_timeout = '5s'`;
  await tx`SET LOCAL TIME ZONE 'UTC'`;
  await tx`SELECT pg_advisory_xact_lock(hashtextextended('realm-history-storage', 0))`;
}

async function lockSource(tx: TransactionSql, source: HistorySource) {
  await tx`LOCK TABLE ${tx(source)} IN SHARE ROW EXCLUSIVE MODE`;
  if (source === "realm_snapshots") {
    await tx`LOCK TABLE realm_history_blocks IN SHARE ROW EXCLUSIVE MODE`;
  }
}

async function loadFile(tx: TransactionSql, file: HistoryFile, target: string) {
  let inserted = 0;
  let buffer: HistoryRecord[] = [];
  async function flush() {
    const result = await tx`INSERT INTO ${tx(target)}
      SELECT * FROM json_populate_recordset(NULL::${tx(file.source)}, ${JSON.stringify(buffer)}::json)`;
    inserted += result.count;
    buffer = [];
  }
  for await (const batch of readHistoryFile(env.HISTORY_ARCHIVE_DIR, file)) {
    buffer.push(...batch);
    if (buffer.length >= 2000) await flush();
  }
  if (buffer.length) await flush();
  if (inserted !== file.rows) throw new Error("Restored history count mismatch");
}

async function seal(tx: TransactionSql, source: HistorySource, day: string, legacy = false) {
  const { realm, daily, values, time } = historyColumns(source);
  if (day >= mutableSince()) throw new Error("Cannot seal a mutable history day");
  const from = legacy ? "history_import" : source === "realm_snapshots" ? "realm_history" : source;
  const filter = legacy ? tx`true` : tx`${dayFilter(tx, source, day)}
    ${from === "realm_history" ? tx`AND history_day = ${day}::date` : tx``}`;
  const columns = ["region_id", "item_id", ...(realm ? ["connected_realm_id"] : []), time, ...values];
  // An additive schema change must not silently disappear from the archive.
  const actual = await tx`SELECT attname FROM pg_attribute WHERE attrelid=${source}::regclass
    AND attnum > 0 AND NOT attisdropped`;
  if (actual.length !== columns.length || actual.some(c => !columns.includes(c.attname))) {
    throw new Error("History format does not cover the current table schema");
  }
  const [present] = await tx`SELECT EXISTS (SELECT FROM ${tx(from)} WHERE ${filter}) AS found`;
  if (!present?.found) return 0;
  const batches = tx<HistoryRecord[]>`
    SELECT ${tx(columns.filter(c => c !== time))},
      ${daily ? tx`date::text AS date` : tx`to_char(snapshot_time,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS snapshot_time`}
    FROM ${tx(from)} WHERE ${filter}
    ORDER BY item_id, region_id, ${realm ? tx`connected_realm_id,` : tx``} ${tx(time)}, id
  `.cursor(2000);
  const { file, latest } = await publishHistoryFile(env.HISTORY_ARCHIVE_DIR, source, day, batches);
  await tx`CREATE TEMP TABLE history_decoded (LIKE ${tx(source)}) ON COMMIT DROP`;
  await loadFile(tx, file, "history_decoded");

  // The potentially long encoding and disk verification run without blocking
  // ingestion. Lock only for the final comparison and ownership transfer.
  if (daily) {
    const detail = source === "commodity_daily" ? "commodity_snapshots" : "realm_snapshots";
    // A summary may be the only SQL record left for a legacy archive.
    // Close the gap between the last detail check and the summary guard.
    await lockSource(tx, detail);
    const table = detail === "commodity_snapshots" ? detail : "realm_history";
    const [raw] = await tx`SELECT EXISTS (SELECT FROM ${tx(table)} WHERE ${dayFilter(tx, detail, day)}
      ${table === "realm_history" ? tx`AND history_day = ${day}::date` : tx``}) AS found`;
    if (raw?.found) throw new Error("Seal detailed history before its summary");
  }
  await lockSource(tx, source);
  const [difference] = await tx`
    WITH original AS (SELECT ${tx(columns)} FROM ${tx(from)} WHERE ${filter}),
         decoded AS (SELECT ${tx(columns)} FROM history_decoded),
         mismatch AS (
           (SELECT * FROM original EXCEPT ALL SELECT * FROM decoded)
           UNION ALL (SELECT * FROM decoded EXCEPT ALL SELECT * FROM original)
         )
    SELECT EXISTS (SELECT FROM mismatch) AS differs
  `;
  if (difference?.differs !== false) throw new Error("Indexed history reconstruction failed");
  if (legacy) {
    const [existing] = await tx`SELECT digest FROM history_files WHERE source=${source} AND day=${day}::date`;
    if (existing?.digest === file.digest) return 0;
    const table = realm ? "realm_history" : source;
    const [overlap] = await tx`SELECT EXISTS (SELECT FROM ${tx(table)} WHERE ${dayFilter(tx, source, day)}
      ${realm ? tx`AND history_day = ${day}::date` : tx``}) AS found`;
    if (overlap?.found) throw new Error("Legacy archive overlaps live history");
  } else {
    if (source === "commodity_snapshots" || source === "realm_snapshots") {
      await checkDailyCoverage(tx, source, day);
    }
    const deleted = await tx`DELETE FROM ${tx(source)} WHERE ${dayFilter(tx, source, day)}`;
    let count = deleted.count;
    if (source === "realm_snapshots") {
      const blocks = await tx`DELETE FROM realm_history_blocks WHERE day=${day}::date
        RETURNING jsonb_array_length(observations) AS samples`;
      for (const block of blocks) count += Number(block.samples);
    }
    if (count !== file.rows) throw new Error("Indexed history deletion count mismatch");
  }
  await tx`INSERT INTO history_files (source, day, digest, rows, latest)
    VALUES (${source}, ${day}::date, ${file.digest}, ${file.rows}, ${JSON.stringify(latest)}::jsonb)`;
  return file.rows;
}

export async function sealHistoryDay(source: HistorySource, day: string) {
  return sql.begin(async tx => {
    await beginDay(tx);
    return seal(tx, source, day);
  });
}

// Keep today and yesterday mutable for incremental rollups and in-flight refreshes.
export async function sealCompletedHistory() {
  const cutoff = mutableSince();
  let rows = 0;
  for (const source of sources) {
    const days = source.endsWith("daily")
      ? await sql`SELECT DISTINCT date::text AS day FROM ${sql(source)} WHERE date < ${cutoff}::date ORDER BY day`
      : await sql`SELECT DISTINCT (snapshot_time AT TIME ZONE 'UTC')::date::text AS day
          FROM ${sql(source)} WHERE snapshot_time < ${cutoff}::date AT TIME ZONE 'UTC'
          ${source === "realm_snapshots" ? sql`UNION SELECT day::text FROM realm_history_blocks WHERE day < ${cutoff}::date` : sql``}
          ORDER BY day`;
    for (const { day } of days) rows += await sealHistoryDay(source, day);
  }
  return rows;
}

const hourlySources = ["commodity_snapshots", "realm_snapshots"] as const;

/**
 * Drops hourly prices older than the given number of days. Daily summaries stay
 * forever, among them the market days that market analysis reads instead.
 *
 * A dropped day leaves the catalog now and the disk on the next run, because a
 * chart or a backup may still be reading its file.
 */
export async function thinHourlyHistory(keepDays: number, now = new Date()) {
  const dayBefore = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const cutoff = dayBefore(keepDays);
  const files = await db.select().from(historyFiles).where(lt(historyFiles.day, cutoff)).orderBy(historyFiles.day, historyFiles.source);

  const cataloged = new Set(files.map((file) => file.digest));
  let deleted = 0;
  let bytes = 0;
  for (const name of await readdir(env.HISTORY_ARCHIVE_DIR)) {
    const [, source, day, digest] = /^([a-z_]+)-(\d{4}-\d{2}-\d{2})-([a-f0-9]{64})\.whi$/.exec(name) ?? [];
    if (!source || !(hourlySources as readonly string[]).includes(source) || day! >= cutoff || cataloged.has(digest!)) continue;
    const path = join(env.HISTORY_ARCHIVE_DIR, name);
    bytes += (await stat(path)).size;
    await unlink(path);
    deleted++;
  }

  let days = 0;
  for (const file of files) {
    if (!(hourlySources as readonly string[]).includes(file.source)) continue;
    await db.transaction(async (tx) => {
      const daily = file.source === "commodity_snapshots" ? "commodity_daily" : "realm_daily";
      const [summary] = await tx.execute(sqlText`SELECT EXISTS (SELECT FROM history_files WHERE source = ${daily} AND day = ${file.day}::date)
        AND (${file.source} = 'realm_snapshots' OR EXISTS (SELECT FROM market_days WHERE market = 'commodity' AND day = ${file.day}::date AND moved IS NOT NULL)) AS found`);
      if (!summary?.found) throw new Error(`No daily summary for ${file.source} on ${file.day}`);
      await tx.delete(historyFiles).where(and(eq(historyFiles.source, file.source), eq(historyFiles.day, file.day)));
    });
    days++;
  }
  return { days, deleted, megabytes: Math.round(bytes / 1e6) };
}

export async function verifyIndexedHistory() {
  let count = 0;
  const files = await sql<HistoryFile[]>`SELECT source, day::text, digest, rows FROM history_files ORDER BY day, source`;
  for (const file of files) {
    for await (const batch of readHistoryFile(env.HISTORY_ARCHIVE_DIR, file)) count += batch.length;
  }
  return { files: files.length, rows: count };
}

// Restore both markets and their summaries together. Never remove the files:
// concurrent snapshots and existing backup manifests may still reference them.
export async function restoreHistoryDay(day: string) {
  return sql.begin(async tx => {
    await beginDay(tx);
    const files = await tx<HistoryFile[]>`DELETE FROM history_files WHERE day=${day}::date
      RETURNING source, day::text, digest, rows`;
    let restored = 0;
    for (const file of files) {
      await lockSource(tx, file.source);
      await loadFile(tx, file, file.source);
      restored += file.rows;
    }
    return restored;
  });
}

// Stream legacy NDJSON through PostgreSQL's exact typed parser. No JSON numbers
// pass through JavaScript. The source archive and its manifest remain untouched.
export async function convertLegacyHistory(path: string) {
  const manifest = JSON.parse(await readFile(path + ".json", "utf8"));
  const source: HistorySource = manifest.table;
  if (manifest.version !== 1 || manifest.hashOf !== "uncompressed-ndjson"
    || !["commodity_snapshots", "realm_snapshots"].includes(source)
    || !/^\d{4}-\d{2}-\d{2}$/.test(manifest.day)) throw new Error("Invalid legacy history manifest");
  return sql.begin(async tx => {
    await beginDay(tx);
    await tx`CREATE TEMP TABLE history_import (LIKE ${tx(source)}, PRIMARY KEY (id)) ON COMMIT DROP`;
    const hash = createHash("sha256");
    let rows = 0;
    async function insert(lines: string[]) {
      const result = await tx`INSERT INTO history_import
        SELECT * FROM json_populate_recordset(NULL::${tx(source)}, ${"[" + lines.join(",") + "]"}::json)`;
      rows += result.count;
    }
    await pipeline(createReadStream(path), createGunzip(), async stream => {
      let pending = "";
      const decoder = new TextDecoder("utf-8", { fatal: true });
      for await (const chunk of stream) {
        hash.update(chunk);
        const lines = (pending + decoder.decode(chunk, { stream: true })).split("\n");
        pending = lines.pop()!;
        if (lines.length) await insert(lines);
      }
      if (pending || decoder.decode()) throw new Error("Incomplete legacy history record");
    });
    if (!rows || rows !== manifest.rows || hash.digest("hex") !== manifest.sha256) {
      throw new Error("Legacy history manifest mismatch");
    }
    return seal(tx, source, manifest.day, true);
  });
}
