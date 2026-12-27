import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, unlink, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";

export const sources = ["commodity_snapshots", "realm_snapshots", "commodity_daily", "realm_daily"] as const;
export type HistorySource = typeof sources[number];
export type HistoryFile = { source: HistorySource; day: string; digest: string; rows: number };
export type HistoryRecord = Record<string, string | number | boolean | null>;
type Key = [region: string, item: number, realm: number | null];
type Frame = [firstItem: number, lastItem: number, offset: number, length: number, hash: string];
type Directory = { version: 1; source: HistorySource; day: string; rows: number; times: string[]; frames: Frame[] };
type Selection = { region: string; items: Set<number>; realm?: number };

export function historyColumns(source: HistorySource) {
  const realm = source.startsWith("realm");
  const daily = source.endsWith("daily");
  const price = realm ? "buyout" : "price";
  const values = ["id", "min_" + price, "avg_" + price];
  if (daily) {
    values.push("max_" + price, "avg_quantity", "observed_quantity", "sample_count", "average_is_exact");
  } else {
    values.push("median_" + price, "max_" + price, "total_quantity", "num_auctions");
    if (!realm) values.push("price_p10", "price_p25");
  }
  values.push("total_value");
  return { realm, daily, values, time: daily ? "date" : "snapshot_time" };
}

const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
export function historyPath(directory: string, file: HistoryFile) {
  if (!sources.includes(file.source) || !/^\d{4}-\d{2}-\d{2}$/.test(file.day) || !/^[a-f0-9]{64}$/.test(file.digest)) {
    throw new Error("Invalid history file identity");
  }
  return join(directory, `${file.source}-${file.day}-${file.digest}.whi`);
}

// Version 1 stores a time slot followed by historyColumns().values. The total
// residual is exact, even when the average was rounded or the quantity was zero.
type Values = (bigint | null)[];
function predict(row: Values, daily: boolean, sign: bigint) {
  const last = row.length - 1;
  if (row[last] != null) row[last] += sign * (row[3] ?? 0n) * (row[6] ?? 0n);
  if (!daily && row[7] != null) row[7] += sign * row[6]!;
}

function encode(rows: Values[]): Buffer {
  const bytes: number[] = [];
  for (let column = 0; column < rows[0]!.length; column++) {
    let previous = 0n;
    for (const row of rows) {
      const value = row[column];
      if (value == null) {
        bytes.push(0);
        previous = 0n;
        continue;
      }
      const delta = value - previous;
      previous = value;
      // ZigZag + 1 reserves zero for NULL.
      let n = delta < 0n ? -2n * delta : 2n * delta + 1n;
      while (n >= 128n) {
        bytes.push(Number(n & 127n) | 128);
        n >>= 7n;
      }
      bytes.push(Number(n));
    }
  }
  return Buffer.from(bytes);
}

function decode(bytes: Buffer, count: number, width: number) {
  const rows = Array.from({ length: count }, (): Values => []);
  let pos = 0;
  for (let column = 0; column < width; column++) {
    let previous = 0n;
    for (const row of rows) {
      let n = 0n;
      for (let shift = 0n; ; shift += 7n) {
        const byte = bytes[pos++];
        if (byte === undefined || shift > 196n) throw new Error("Invalid history integer");
        n |= BigInt(byte & 127) << shift;
        if (byte < 128) break;
      }
      previous = !n ? 0n : previous + (n & 1n ? n / 2n : -(n / 2n));
      row.push(n ? previous : null);
    }
  }
  if (pos !== bytes.length) throw new Error("Unexpected trailing history bytes");
  return rows;
}

async function readAt(handle: FileHandle, offset: number, length: number) {
  const data = Buffer.alloc(length);
  for (let done = 0; done < length;) {
    const { bytesRead } = await handle.read(data, done, length - done, offset + done);
    if (!bytesRead) throw new Error("Truncated history file");
    done += bytesRead;
  }
  return data;
}

async function readDirectory(handle: FileHandle, file: HistoryFile): Promise<Directory> {
  const size = (await handle.stat()).size;
  const length = (await readAt(handle, size - 4, 4)).readUInt32LE();
  if (length > size - 4) throw new Error("Truncated history directory");
  const header = await readAt(handle, size - length - 4, length);
  if (hash(header) !== file.digest) throw new Error("History directory checksum mismatch");
  const index: Directory = JSON.parse(gunzipSync(header).toString());
  if (index.version !== 1 || index.source !== file.source || index.day !== file.day || index.rows !== file.rows) {
    throw new Error("History catalog mismatch");
  }
  return index;
}

export interface HistorySeries { region: string; itemId: number; realmId: number | null; times: string[]; price: Float64Array; quantity: Float64Array }

// Whole-market statistics need only the lowest price and quantity of every
// series. Skipping the exact-integer reconstruction makes a day take
// milliseconds. Prices and quantities stay far below 2^53. NULL becomes NaN.
export async function* scanHistoryFile(directory: string, file: HistoryFile): AsyncGenerator<HistorySeries[]> {
  const handle = await open(historyPath(directory, file), "r");
  try {
    const index = await readDirectory(handle, file);
    const quantityColumn = historyColumns(file.source).daily ? 5 : 6;
    for (const [, , offset, bytes, digest] of index.frames) {
      const frame = await readAt(handle, offset, bytes);
      if (hash(frame) !== digest) throw new Error("History block checksum mismatch");
      const data = gunzipSync(frame);
      const end = data.indexOf(10);
      const keys: [Key, number, number][] = JSON.parse(data.toString("utf8", 0, end));
      let start = end + 1;
      const batch: HistorySeries[] = [];
      for (const [[region, itemId, realmId], count, length] of keys) {
        const times: string[] = [];
        const price = new Float64Array(count);
        const quantity = new Float64Array(count);
        let position = start;
        for (let column = 0; column <= quantityColumn; column++) {
          let previous = 0;
          for (let i = 0; i < count; i++) {
            let n = 0;
            let scale = 1;
            let byte: number;
            do {
              byte = data[position++]!;
              n += (byte & 127) * scale;
              scale *= 128;
            } while (byte > 127);
            previous = n === 0 ? 0 : previous + (n % 2 ? (n - 1) / 2 : -n / 2);
            if (column === 0) times.push(index.times[previous]!);
            else if (column === 2) price[i] = n === 0 ? NaN : previous;
            else if (column === quantityColumn) quantity[i] = n === 0 ? NaN : previous;
          }
        }
        start += length;
        batch.push({ region, itemId, realmId, times, price, quantity });
      }
      yield batch;
    }
  } finally {
    await handle.close();
  }
}

export async function* readHistoryFile(directory: string, file: HistoryFile, filter?: Selection) {
  const handle = await open(historyPath(directory, file), "r");
  try {
    const index = await readDirectory(handle, file);
    const { values, time, daily } = historyColumns(file.source);
    const items = filter && [...filter.items].sort((a, b) => a - b);
    let cursor = 0;
    let count = 0;
    for (const [first, last, offset, bytes, digest] of index.frames) {
      if (items) {
        while (cursor < items.length && items[cursor]! < first) cursor++;
        if (cursor === items.length) break;
        if (items[cursor]! > last) continue;
      }
      const frame = await readAt(handle, offset, bytes);
      if (hash(frame) !== digest) throw new Error("History block checksum mismatch");
      const data = gunzipSync(frame);
      const end = data.indexOf(10);
      const keys: [Key, number, number][] = JSON.parse(data.toString("utf8", 0, end));
      let pos = end + 1;
      const batch: HistoryRecord[] = [];
      for (const [[region, item, realm], n, length] of keys) {
        const payload = data.subarray(pos, pos + length);
        pos += length;
        if (filter && (region !== filter.region || !filter.items.has(item)
          || (filter.realm !== undefined && realm !== filter.realm))) continue;
        for (const row of decode(payload, n, values.length + 1)) {
          predict(row, daily, 1n);
          const stamp = index.times[Number(row[0])];
          if (!stamp) throw new Error("Invalid history time slot");
          const result: HistoryRecord = { region_id: region, item_id: item, [time]: stamp };
          if (realm !== null) result.connected_realm_id = realm;
          values.forEach((name, i) => {
            const value = row[i + 1];
            result[name] = value == null ? null : name === "average_is_exact" ? value === 1n : String(value);
          });
          batch.push(result);
        }
      }
      if (pos !== data.length) throw new Error("Invalid history block length");
      count += batch.length;
      if (batch.length) yield batch;
    }
    if (!filter && count !== file.rows) throw new Error("History record count mismatch");
  } finally {
    await handle.close();
  }
}

// Caller supplies item-ordered rows. Only the current frame and sparse index
// stay resident. The catalog is the visibility boundary, never a directory scan.
export async function publishHistoryFile(
  directory: string, source: HistorySource, day: string, batches: AsyncIterable<HistoryRecord[]>,
) {
  await mkdir(directory, { recursive: true });
  const pending = join(directory, randomUUID() + ".partial");
  const handle = await open(pending, "wx", 0o600);
  try {
    const { values, time, daily, realm } = historyColumns(source);
    const index: Directory = { version: 1, source, day, rows: 0, times: [], frames: [] };
    const latest: Record<string, string> = {};
    const slots = new Map<string, number>();
    const series: { key: Key; rows: Values[] }[] = [];
    let offset = 0;
    async function flush() {
      if (!series.length) return;
      const parts = series.map(s => encode(s.rows));
      const keys = series.map((s, i) => [s.key, s.rows.length, parts[i]!.length]);
      const frame = gzipSync(Buffer.concat([Buffer.from(JSON.stringify(keys) + "\n"), ...parts]));
      index.frames.push([series[0]!.key[1], series.at(-1)!.key[1], offset, frame.length, hash(frame)]);
      await handle.writeFile(frame);
      offset += frame.length;
      series.length = 0;
    }
    for await (const batch of batches) {
      for (const r of batch) {
        const key: Key = [String(r.region_id), Number(r.item_id), realm ? Number(r.connected_realm_id) : null];
        const stamp = String(r[time]);
        if (stamp.slice(0, 10) !== day) throw new Error("Observation outside history day");
        if (realm && !daily) {
          const scope = key[0] + ":" + key[2];
          if (!latest[scope] || latest[scope] < stamp) latest[scope] = stamp;
        }
        if (!slots.has(stamp)) {
          slots.set(stamp, slots.size);
          index.times.push(stamp);
        }
        let current = series.at(-1);
        if (!current || current.rows.length >= 512 || current.key.some((v, i) => v !== key[i])) {
          if (series.length >= (daily ? 256 : 32)) await flush();
          current = { key, rows: [] };
          series.push(current);
        }
        const row = [BigInt(slots.get(stamp)!), ...values.map(name => {
          const value = r[name];
          if (value === undefined || (typeof value === "number" && !Number.isSafeInteger(value))) {
            throw new Error("Invalid history column " + name);
          }
          return value === null ? null : BigInt(value);
        })];
        predict(row, daily, -1n);
        current.rows.push(row);
        index.rows++;
      }
    }
    await flush();
    if (!index.rows) throw new Error("Refusing to publish empty history");
    const header = gzipSync(JSON.stringify(index));
    const length = Buffer.alloc(4);
    length.writeUInt32LE(header.length);
    await handle.writeFile(Buffer.concat([header, length]));
    await handle.sync();
    await handle.close();
    const file = { source, day, digest: hash(header), rows: index.rows };
    // A crash between publication and commit can leave an identical orphan.
    // Link without replacement. The caller must verify the final file before commit.
    try {
      await link(pending, historyPath(directory, file));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    if (process.platform !== "win32") {
      const dir = await open(directory, "r");
      try { await dir.sync(); } finally { await dir.close(); }
    }
    return { file, latest };
  } finally {
    await handle.close();
    await unlink(pending);
  }
}
