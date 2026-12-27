import { isDatabaseId } from "./validation";
import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { items, realms } from "../db/schema";
import { getMarketStatus } from "../services/market-refresh-cycle";
import { getItemSummaries, type ItemSummary } from "../services/item-summaries";
import { getMarketAnalytics, getObservation, type ItemStats, type MarketAnalytics } from "../services/market-analytics";
import { activityHours, findDips, findSpikes, isSectorId, priceReversion, summarizeSectors, weekdayTable } from "../services/market-insights";
import { findRealmFlips, FLIP_KINDS, type FlipKind } from "../services/realm-flips";
import { getTokenPrice } from "../services/wow-token";

const marketRoutes = new Hono();

marketRoutes.get("/summary", async (c) => {
  const region = c.req.query("region") || "eu";
  if (region !== "eu") return c.json({ error: "Only the EU region is available" }, 400);

  const connectedRealmIdValue = c.req.query("connectedRealmId");
  const connectedRealmId = connectedRealmIdValue ? Number(connectedRealmIdValue) : undefined;
  if (connectedRealmIdValue && !isDatabaseId(connectedRealmId)) {
    return c.json({ error: "Invalid connected realm ID" }, 400);
  }

  try {
    const [counts] = await db
      .select({
        total: sql<number>`count(*) filter (where ${items.marketType} is not null)::int`,
        commodities: sql<number>`count(*) filter (where ${items.marketType} = 'commodity')::int`,
        realmItems: sql<number>`count(*) filter (where ${items.marketType} = 'realm')::int`,
        pendingMetadata: sql<number>`count(*) filter (where ${items.metadataStatus} = 'pending')::int`,
      })
      .from(items);

    const [marketStatus, tokenPrice] = await Promise.all([getMarketStatus(region), getTokenPrice(region)]);
    const realmDates = marketStatus.realms.flatMap((scope) => (scope.latestAt ? [scope.latestAt] : []));

    let selectedRealm: { id: number; name: string } | null = null;
    if (connectedRealmId !== undefined) {
      const names = await db
        .select({ name: realms.name })
        .from(realms)
        .where(and(eq(realms.regionId, region), eq(realms.connectedRealmId, connectedRealmId)))
        .orderBy(realms.name);
      if (names.length > 0) selectedRealm = { id: connectedRealmId, name: names.map((row) => row.name).join(" / ") };
    }

    c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    return c.json({
      region,
      itemCount: counts?.total ?? 0,
      commodityCount: counts?.commodities ?? 0,
      realmItemCount: counts?.realmItems ?? 0,
      pendingMetadataCount: counts?.pendingMetadata ?? 0,
      commodityObservedAt: marketStatus.commodity.latestAt,
      realmOldestObservedAt: realmDates.length > 0 ? new Date(Math.min(...realmDates.map((date) => date.getTime()))) : null,
      realmNewestObservedAt: realmDates.length > 0 ? new Date(Math.max(...realmDates.map((date) => date.getTime()))) : null,
      connectedRealmCount: marketStatus.realms.length,
      marketStatus,
      tokenPrice,
      selectedRealm,
    });
  } catch (error) {
    console.error("[Market] Failed to build summary:", error);
    return c.json({ error: "Failed to load market summary" }, 500);
  }
});

const REGION = "eu";
const PERIODS = { day: "change1d", week: "change7d", month: "change30d", quarter: "change90d" } as const;

async function withItems<T extends { itemId: number }>(rows: T[], analytics: MarketAnalytics): Promise<Array<{ item: ItemSummary; stats: ItemStats } & Omit<T, "itemId">>> {
  const summaries = await getItemSummaries(rows.map((row) => row.itemId));
  return rows.flatMap(({ itemId, ...row }) => {
    const item = summaries.get(itemId);
    const stats = analytics.stats.get(itemId);
    return item && stats ? [{ item, stats, ...row }] : [];
  });
}

// ─── GET /overview — What the front page shows ──────────────────────

marketRoutes.get("/overview", async (c) => {
  try {
    const analytics = await getMarketAnalytics(REGION);
    if (!analytics) return c.json({ observedAt: null, sectors: [], movers: null, dips: [], spikes: [], shortages: [] });
    const traded = [...analytics.expansionItems].flatMap((id) => {
      const stats = analytics.stats.get(id);
      return stats?.market === "commodity" && stats.steady ? [stats] : [];
    });
    const top = (key: keyof ItemStats, direction: 1 | -1, limit = 15) => traded
      .filter((stats) => stats[key] !== null && direction * (stats[key] as number) > 0)
      .sort((a, b) => direction * ((b[key] as number) - (a[key] as number))).slice(0, limit)
      .map(({ itemId }) => ({ itemId }));
    const movers = Object.fromEntries(await Promise.all(Object.entries(PERIODS).map(async ([period, key]) => {
      const [up, down] = await Promise.all([withItems(top(key, 1), analytics), withItems(top(key, -1), analytics)]);
      return [period, { up, down }];
    })));
    const [dips, spikes, shortages] = await Promise.all([
      withItems(findDips(analytics).slice(0, 15), analytics), withItems(findSpikes(analytics).slice(0, 15), analytics), withItems(top("supplyChange", -1), analytics),
    ]);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ observedAt: analytics.observedAt, sectors: summarizeSectors(analytics), movers, dips, spikes, shortages });
  } catch (error) {
    console.error("[Market] Failed to build overview:", error);
    return c.json({ error: "Failed to load the market overview" }, 500);
  }
});

// ─── GET /timing — When the market trades ───────────────────────────

marketRoutes.get("/timing", async (c) => {
  const sector = c.req.query("sector") || "all";
  if (sector !== "all" && !isSectorId(sector)) return c.json({ error: "Invalid sector" }, 400);
  try {
    const analytics = await getMarketAnalytics(REGION);
    if (!analytics) return c.json({ days: 0, hours: null, weekdays: [] });
    c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=3600");
    return c.json({ days: analytics.commodityDays.length, hours: activityHours(analytics, sector), weekdays: weekdayTable(analytics) });
  } catch (error) {
    console.error("[Market] Failed to build timing:", error);
    return c.json({ error: "Failed to load market timing" }, 500);
  }
});

// ─── GET /dips — Commodities below and above their usual price ──────

marketRoutes.get("/dips", async (c) => {
  try {
    const analytics = await getMarketAnalytics(REGION);
    if (!analytics) return c.json({ dips: [], spikes: [], record: null });
    const [dips, spikes] = await Promise.all([withItems(findDips(analytics).slice(0, 150), analytics), withItems(findSpikes(analytics).slice(0, 150), analytics)]);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ dips, spikes, record: priceReversion(analytics) });
  } catch (error) {
    console.error("[Market] Failed to find dips:", error);
    return c.json({ error: "Failed to load commodity flips" }, 500);
  }
});

// ─── GET /realm-flips — Buy on one realm, sell on another ───────────

marketRoutes.get("/realm-flips", async (c) => {
  const connectedRealmId = Number(c.req.query("connectedRealmId"));
  if (!isDatabaseId(connectedRealmId)) return c.json({ error: "A connected realm is required" }, 400);
  const direction = c.req.query("direction") || "to";
  if (direction !== "to" && direction !== "from") return c.json({ error: "Invalid direction" }, 400);
  const kind = c.req.query("kind");
  if (kind && !(FLIP_KINDS as readonly string[]).includes(kind)) return c.json({ error: "Invalid item kind" }, 400);
  const budgetQuery = c.req.query("budget");
  const budget = budgetQuery ? Number(budgetQuery) : undefined;
  if (budget !== undefined && (!Number.isSafeInteger(budget) || budget <= 0)) return c.json({ error: "Invalid budget" }, 400);
  try {
    const observation = await getObservation(REGION);
    if (!observation) return c.json([]);
    const flips = await findRealmFlips({ regionId: REGION, connectedRealmId, observationKey: observation.key, direction, kind: kind as FlipKind | undefined, budget, limit: 200 });
    const summaries = await getItemSummaries(flips.map((flip) => flip.itemId));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(flips.map(({ itemId, ...flip }) => ({ item: summaries.get(itemId)!, ...flip })));
  } catch (error) {
    console.error("[Market] Failed to find realm flips:", error);
    return c.json({ error: "Failed to load realm flips" }, 500);
  }
});

export default marketRoutes;
