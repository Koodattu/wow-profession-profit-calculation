import { historyRelation, type HistoryTransaction } from "./history-relation";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { commodityDaily, commoditySnapshots, realmDaily, realmHistory } from "../db/schema";
import { getCurrentItemMarkets, type MarketQuote } from "./current-market";

export const HISTORY_RANGES = ["24h", "7d", "14d", "30d", "6m", "1y", "all"] as const;

export type HistoryRange = (typeof HISTORY_RANGES)[number];
export type MarketHistoryType = "auto" | "commodity" | "realm";

export interface MarketHistoryPoint {
  time: string;
  resolution?: "hourly" | "daily" | "current";
  sample_count?: number | null;
  average_is_exact?: boolean | null;
  min_price: number | null;
  avg_price: number | null;
  median_price: number | null;
  max_price: number | null;
  total_quantity: number | null;
}

export interface MarketHistoryRequest {
  regionId: string;
  itemIds: number[];
  range: HistoryRange;
  type?: MarketHistoryType;
  connectedRealmId?: number;
}

export interface HistoryRow {
  itemId: number;
  time: Date | string;
  min_price: number | null;
  avg_price: number | null;
  median_price: number | null;
  max_price: number | null;
  total_quantity: number | null;
  sample_count?: number | null;
  average_is_exact?: boolean | null;
}

export function isHistoryRange(value: string): value is HistoryRange {
  return (HISTORY_RANGES as readonly string[]).includes(value);
}

function getTimeRangeCutoff(range: HistoryRange): Date | null {
  const now = new Date();
  switch (range) {
    case "24h":
      return new Date(now.getTime() - 24 * 60 * 60 * 1_000);
    case "7d":
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1_000);
    case "14d":
      return new Date(now.getTime() - 14 * 24 * 60 * 60 * 1_000);
    case "30d":
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1_000);
    case "6m":
      return new Date(now.getTime() - 180 * 24 * 60 * 60 * 1_000);
    case "1y":
      return new Date(now.getTime() - 365 * 24 * 60 * 60 * 1_000);
    case "all":
      return null;
  }
}

function useDailyTable(range: HistoryRange): boolean {
  return range === "6m" || range === "1y" || range === "all";
}

function normalizePoint(row: HistoryRow, resolution: "hourly" | "daily"): MarketHistoryPoint {
  return {
    time: row.time instanceof Date ? row.time.toISOString() : String(row.time),
    resolution,
    sample_count: row.sample_count == null ? null : Number(row.sample_count),
    average_is_exact: row.average_is_exact ?? null,
    min_price: row.min_price == null ? null : Number(row.min_price),
    avg_price: row.avg_price == null ? null : Number(row.avg_price),
    median_price: row.median_price == null ? null : Number(row.median_price),
    max_price: row.max_price == null ? null : Number(row.max_price),
    total_quantity: row.total_quantity == null ? null : Number(row.total_quantity),
  };
}

function groupHistory(rows: HistoryRow[], itemIds: number[], resolution: "hourly" | "daily"): Map<number, MarketHistoryPoint[]> {
  const grouped = new Map(itemIds.map((itemId) => [itemId, [] as MarketHistoryPoint[]]));
  for (const row of rows) grouped.get(row.itemId)?.push(normalizePoint(row, resolution));
  return grouped;
}

function quoteAsPoint(quote: MarketQuote | null | undefined): MarketHistoryPoint[] {
  if (!quote) return [];
  return [
    {
      time: quote.observedAt instanceof Date ? quote.observedAt.toISOString() : String(quote.observedAt),
      resolution: "current",
      sample_count: null,
      average_is_exact: null,
      min_price: quote.minPrice,
      avg_price: quote.avgPrice,
      median_price: quote.medianPrice,
      max_price: quote.maxPrice,
      total_quantity: quote.totalQuantity,
    },
  ];
}

async function getCommodityHistory(tx: HistoryTransaction, itemIds: number[], regionId: string, range: HistoryRange): Promise<Map<number, MarketHistoryPoint[]>> {
  if (itemIds.length === 0) return new Map();
  const cutoff = getTimeRangeCutoff(range);
  const query = await historyRelation(tx, useDailyTable(range) ? "commodity_daily" : "commodity_snapshots",
    itemIds, regionId, cutoff);

  if (useDailyTable(range)) {
    const conditions = [inArray(commodityDaily.itemId, itemIds), eq(commodityDaily.regionId, regionId)];
    if (cutoff) conditions.push(gte(commodityDaily.date, cutoff.toISOString().split("T")[0]!));
    const rows = await query(relation => tx
      .select({
        itemId: sql<number>`${commodityDaily.itemId}`,
        time: sql<string>`${commodityDaily.date}`,
        min_price: sql<number | null>`${commodityDaily.minPrice}`,
        avg_price: sql<number | null>`${commodityDaily.avgPrice}`,
        median_price: sql<number | null>`NULL`,
        max_price: sql<number | null>`${commodityDaily.maxPrice}`,
        total_quantity: sql<number | null>`${commodityDaily.avgQuantity}`,
        sample_count: sql<number | null>`${commodityDaily.sampleCount}`,
        average_is_exact: sql<boolean>`${commodityDaily.averageIsExact}`,
      })
      .from(relation)
      .where(and(...conditions))
      .orderBy(commodityDaily.itemId, desc(commodityDaily.date)));
    return groupHistory(rows, itemIds, "daily");
  }

  const conditions = [inArray(commoditySnapshots.itemId, itemIds), eq(commoditySnapshots.regionId, regionId)];
  if (cutoff) conditions.push(gte(commoditySnapshots.snapshotTime, cutoff));
  const hourBucket = sql<Date>`date_trunc('hour', ${commoditySnapshots.snapshotTime})`;
  const rows = await query(relation => tx
    .select({
      itemId: sql<number>`${commoditySnapshots.itemId}`,
      time: hourBucket,
      min_price: sql<number>`(array_agg(${commoditySnapshots.minPrice} ORDER BY ${commoditySnapshots.snapshotTime} DESC, ${commoditySnapshots.id} DESC))[1]`,
      avg_price: sql<number>`(array_agg(${commoditySnapshots.avgPrice} ORDER BY ${commoditySnapshots.snapshotTime} DESC, ${commoditySnapshots.id} DESC))[1]`,
      median_price: sql<number>`(array_agg(${commoditySnapshots.medianPrice} ORDER BY ${commoditySnapshots.snapshotTime} DESC, ${commoditySnapshots.id} DESC))[1]`,
      max_price: sql<number>`(array_agg(${commoditySnapshots.maxPrice} ORDER BY ${commoditySnapshots.snapshotTime} DESC, ${commoditySnapshots.id} DESC))[1]`,
      total_quantity: sql<number>`(array_agg(${commoditySnapshots.totalQuantity} ORDER BY ${commoditySnapshots.snapshotTime} DESC, ${commoditySnapshots.id} DESC))[1]`,
    })
    .from(relation)
    .where(and(...conditions))
    .groupBy(commoditySnapshots.itemId, hourBucket)
    .orderBy(commoditySnapshots.itemId, desc(hourBucket)));
  return groupHistory(rows, itemIds, "hourly");
}

async function getRealmHistory(
  tx: HistoryTransaction,
  itemIds: number[],
  regionId: string,
  range: HistoryRange,
  connectedRealmId?: number,
): Promise<Map<number, MarketHistoryPoint[]>> {
  if (itemIds.length === 0) return new Map();
  const cutoff = getTimeRangeCutoff(range);
  const query = await historyRelation(tx, useDailyTable(range) ? "realm_daily" : "realm_snapshots",
    itemIds, regionId, cutoff, connectedRealmId);

  if (useDailyTable(range)) {
    const conditions = [inArray(realmDaily.itemId, itemIds), eq(realmDaily.regionId, regionId)];
    if (cutoff) conditions.push(gte(realmDaily.date, cutoff.toISOString().split("T")[0]!));
    if (connectedRealmId !== undefined) conditions.push(eq(realmDaily.connectedRealmId, connectedRealmId));
    const rows = await query(relation => tx
      .select({
        itemId: sql<number>`${realmDaily.itemId}`,
        time: sql<string>`${realmDaily.date}`,
        min_price: sql<number>`min(${realmDaily.minBuyout})::bigint`,
        avg_price: sql<number>`round(sum(coalesce(${realmDaily.totalValue}, ${realmDaily.avgBuyout}::numeric * ${realmDaily.avgQuantity})) / nullif(sum(coalesce(${realmDaily.observedQuantity}, ${realmDaily.avgQuantity})), 0))::bigint`,
        median_price: sql<number | null>`NULL`,
        max_price: sql<number>`max(${realmDaily.maxBuyout})::bigint`,
        total_quantity: sql<number>`sum(${realmDaily.avgQuantity})::bigint`,
        sample_count: sql<number | null>`CASE WHEN count(${realmDaily.sampleCount}) = count(*) THEN sum(${realmDaily.sampleCount})::int ELSE NULL END`,
        average_is_exact: sql<boolean>`bool_and(${realmDaily.averageIsExact})`,
      })
      .from(relation)
      .where(and(...conditions))
      .groupBy(realmDaily.itemId, realmDaily.date)
      .orderBy(realmDaily.itemId, desc(realmDaily.date)));
    return groupHistory(rows, itemIds, "daily");
  }

  const conditions = [inArray(realmHistory.itemId, itemIds), eq(realmHistory.regionId, regionId)];
  if (cutoff) conditions.push(gte(realmHistory.snapshotTime, cutoff), gte(realmHistory.historyDay, cutoff.toISOString().slice(0, 10)));
  if (connectedRealmId !== undefined) conditions.push(eq(realmHistory.connectedRealmId, connectedRealmId));
  const hourBucket = sql<Date>`date_trunc('hour', ${realmHistory.snapshotTime})`;
  if (connectedRealmId === undefined) {
    const rows = await query(async relation => {
      const result = await tx.execute(sql`
        WITH per_realm AS (
          SELECT DISTINCT ON (item_id, connected_realm_id, ${hourBucket})
            item_id, connected_realm_id, ${hourBucket} AS hour,
            min_buyout, avg_buyout, max_buyout, total_quantity, total_value
          FROM ${relation} WHERE ${and(...conditions)}
          ORDER BY item_id, connected_realm_id, ${hourBucket}, snapshot_time DESC, id DESC
        )
        SELECT item_id AS "itemId", hour AS time,
          min(min_buyout)::bigint AS min_price,
          round(sum(coalesce(total_value, coalesce(avg_buyout, min_buyout)::numeric * total_quantity)) / nullif(sum(total_quantity), 0))::bigint AS avg_price,
          NULL::bigint AS median_price, max(max_buyout)::bigint AS max_price,
          sum(total_quantity)::bigint AS total_quantity
        FROM per_realm GROUP BY item_id, hour ORDER BY item_id, hour DESC
      `);
      return Array.from(result).map((row) => ({
        itemId: Number(row.itemId), time: row.time as Date | string,
        min_price: Number(row.min_price), avg_price: row.avg_price == null ? null : Number(row.avg_price),
        median_price: null, max_price: row.max_price == null ? null : Number(row.max_price),
        total_quantity: Number(row.total_quantity),
      }));
    });
    return groupHistory(rows, itemIds, "hourly");
  }
  const rows = await query(relation => tx
    .select({
      itemId: sql<number>`${realmHistory.itemId}`,
      time: hourBucket,
      min_price: sql<number>`(array_agg(${realmHistory.minBuyout} ORDER BY ${realmHistory.snapshotTime} DESC, ${realmHistory.id} DESC))[1]`,
      avg_price: sql<number>`(array_agg(${realmHistory.avgBuyout} ORDER BY ${realmHistory.snapshotTime} DESC, ${realmHistory.id} DESC))[1]`,
      median_price: sql<number>`(array_agg(${realmHistory.medianBuyout} ORDER BY ${realmHistory.snapshotTime} DESC, ${realmHistory.id} DESC))[1]`,
      max_price: sql<number>`(array_agg(${realmHistory.maxBuyout} ORDER BY ${realmHistory.snapshotTime} DESC, ${realmHistory.id} DESC))[1]`,
      total_quantity: sql<number>`(array_agg(${realmHistory.totalQuantity} ORDER BY ${realmHistory.snapshotTime} DESC, ${realmHistory.id} DESC))[1]`,
    })
    .from(relation)
    .where(and(...conditions))
    .groupBy(realmHistory.itemId, hourBucket)
    .orderBy(realmHistory.itemId, desc(hourBucket)));
  return groupHistory(rows, itemIds, "hourly");
}

/** Daily figures of an item whose hourly prices are not kept, over the whole region. */
async function getMarketDays(tx: HistoryTransaction, itemId: number, regionId: string, range: HistoryRange): Promise<MarketHistoryPoint[]> {
  const cutoff = getTimeRangeCutoff(range);
  const rows = await tx.execute<{ time: string; price: number; quantity: number }>(sql`
    SELECT day::text AS time, round(prices[position])::float8 AS price, round(quantities[position])::float8 AS quantity
    FROM market_days, array_position(item_ids, ${itemId}) AS position
    WHERE region_id = ${regionId} AND market = 'realm' AND position IS NOT NULL
      ${cutoff ? sql`AND day >= ${cutoff.toISOString().slice(0, 10)}::date` : sql``}
    ORDER BY day DESC
  `);
  return Array.from(rows, (row) => normalizePoint({ itemId, time: row.time, min_price: row.price, avg_price: null, median_price: null, max_price: null, total_quantity: row.quantity }, "daily"));
}

export async function getMarketHistories(request: MarketHistoryRequest): Promise<Map<number, MarketHistoryPoint[]>> {
  const { regionId, range, connectedRealmId, type = "auto" } = request;
  const itemIds = [...new Set(request.itemIds)];
  if (itemIds.length === 0) return new Map();

  const { commodityHistory, realmHistory } = await db.transaction(async tx => {
    const commodityHistory = type === "realm"
      ? new Map<number, MarketHistoryPoint[]>()
      : await getCommodityHistory(tx, itemIds, regionId, range);
    // Auto always prefers commodity history. Avoid reading unrelated realm
    // files and duplicating query work for recipes whose inputs are commodities.
    const realmIds = type === "auto" ? itemIds.filter(id => !commodityHistory.get(id)?.length) : itemIds;
    const realmHistory = type === "commodity"
      ? new Map<number, MarketHistoryPoint[]>()
      : await getRealmHistory(tx, realmIds, regionId, range, connectedRealmId);
    if (type === "realm" && connectedRealmId === undefined && useDailyTable(range)) {
      for (const id of itemIds) if (!realmHistory.get(id)?.length) realmHistory.set(id, await getMarketDays(tx, id, regionId, range));
    }
    return { commodityHistory, realmHistory };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });

  const primary = type === "realm" ? realmHistory : commodityHistory;
  const itemIdsNeedingCurrent = itemIds.filter(id => !primary.get(id)?.length);
  const currentMarkets =
    itemIdsNeedingCurrent.length === 0
      ? new Map()
      : await getCurrentItemMarkets(regionId, itemIdsNeedingCurrent, connectedRealmId);

  const result = new Map<number, MarketHistoryPoint[]>();
  for (const itemId of itemIds) {
    const commodity = commodityHistory.get(itemId) ?? [];
    const realm = realmHistory.get(itemId) ?? [];
    const market = currentMarkets.get(itemId);
    if (type === "commodity") {
      result.set(itemId, commodity.length > 0 ? commodity : quoteAsPoint(market?.commodityQuote));
      continue;
    }
    if (type === "realm") {
      const quote = connectedRealmId === undefined ? market?.euRealmBenchmark : market?.selectedRealmQuote;
      result.set(itemId, realm.length > 0 ? realm : quoteAsPoint(quote));
      continue;
    }

    if (commodity.length > 0) {
      result.set(itemId, commodity);
    } else if (market?.commodityQuote) {
      result.set(itemId, quoteAsPoint(market.commodityQuote));
    } else if (realm.length > 0) {
      result.set(itemId, realm);
    } else {
      result.set(itemId, quoteAsPoint(market?.currentQuote));
    }
  }

  return result;
}

export async function getItemMarketHistory(
  itemId: number,
  regionId: string,
  range: HistoryRange,
  type: MarketHistoryType = "auto",
  connectedRealmId?: number,
): Promise<MarketHistoryPoint[]> {
  return (await getMarketHistories({ itemIds: [itemId], regionId, range, type, connectedRealmId })).get(itemId) ?? [];
}
