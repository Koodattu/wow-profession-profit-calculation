import { isDatabaseId, requestRegion } from "./validation";
import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { game } from "../config/game";
import { db } from "../db";
import { items, realms } from "../db/schema";
import { getMarketStatus } from "../services/market-refresh-cycle";
import { getItemSummaries, type ItemSummary } from "../services/item-summaries";
import { getMarketAnalytics, getObservation, type ItemStats, type MarketAnalytics } from "../services/market-analytics";
import { activityHours, findDips, findSpikes, isSectorId, priceReversion, summarizeSectors, weekdayTable } from "../services/market-insights";
import { LEVEL_RANGES } from "../services/ending-values";
import { findDisenchantFlips } from "../services/disenchanting";
import { findGearFlips } from "../services/gear-flips";
import { filterFlips, parseFlipFilters, type FlipFilters } from "../services/flip-filters";
import { getMarketTotals, type Market } from "../services/market-totals";
import { describeVariants, findRealmFlips, FLIP_KINDS, type FlipKind } from "../services/realm-flips";
import { getSales } from "../services/sales";
import { findPriceMoves, findTimeFlips, isSellWindow, weekRhythm } from "../services/time-flips";
import { getTokenHistory, getTokenPrice } from "../services/wow-token";

const marketRoutes = new Hono();

marketRoutes.get("/summary", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);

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
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  try {
    const analytics = await getMarketAnalytics(region);
    if (!analytics) return c.json({ observedAt: null, days: 0, sectors: [], movers: null, dips: [], spikes: [], shortages: [] });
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
    return c.json({ observedAt: analytics.observedAt, days: analytics.commodityDays.length, sectors: summarizeSectors(analytics), movers, dips, spikes, shortages });
  } catch (error) {
    console.error("[Market] Failed to build overview:", error);
    return c.json({ error: "Failed to load the market overview" }, 500);
  }
});

// ─── GET /timing — When the market trades ───────────────────────────

marketRoutes.get("/timing", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const sector = c.req.query("sector") || "all";
  if (sector !== "all" && !isSectorId(sector)) return c.json({ error: "Invalid sector" }, 400);
  try {
    const analytics = await getMarketAnalytics(region);
    if (!analytics) return c.json({ days: 0, hours: null, weekdays: [] });
    c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=3600");
    return c.json({ days: analytics.commodityDays.length, hours: activityHours(analytics, sector), weekdays: weekdayTable(analytics) });
  } catch (error) {
    console.error("[Market] Failed to build timing:", error);
    return c.json({ error: "Failed to load market timing" }, 500);
  }
});

function flipFilters(query: Record<string, string>): FlipFilters | null {
  try {
    return parseFlipFilters(query);
  } catch {
    return null;
  }
}

// ─── GET /dips — Commodities below and above their usual price ──────

marketRoutes.get("/dips", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const filters = flipFilters(c.req.query());
  if (!filters) return c.json({ error: "Invalid filters" }, 400);
  try {
    const analytics = await getMarketAnalytics(region);
    if (!analytics) return c.json({ days: 0, dips: { rows: [], choices: null }, spikes: { rows: [], choices: null }, record: null });
    const list = async <T extends { itemId: number }>(found: T[]) => {
      const { rows, choices } = await filterFlips(found, filters);
      return { rows: await withItems(rows.slice(0, 150), analytics), choices };
    };
    const [dips, spikes] = await Promise.all([list(findDips(analytics)), list(findSpikes(analytics))]);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ days: analytics.commodityDays.length, dips, spikes, record: priceReversion(analytics) });
  } catch (error) {
    console.error("[Market] Failed to find dips:", error);
    return c.json({ error: "Failed to load commodity flips" }, 500);
  }
});

// ─── GET /realm-flips — Buy on one realm, sell on another ───────────

marketRoutes.get("/realm-flips", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const connectedRealmId = Number(c.req.query("connectedRealmId"));
  if (!isDatabaseId(connectedRealmId)) return c.json({ error: "A connected realm is required" }, 400);
  const direction = c.req.query("direction") || "to";
  if (direction !== "to" && direction !== "from" && direction !== "between") return c.json({ error: "Invalid direction" }, 400);
  const ownRealmIds = [...new Set([connectedRealmId, ...(c.req.query("realms")?.split(",").map(Number) ?? [])])];
  if (ownRealmIds.length > 20 || !ownRealmIds.every(isDatabaseId)) return c.json({ error: "Invalid realms" }, 400);
  const kind = c.req.query("kind");
  if (kind && !(FLIP_KINDS as readonly string[]).includes(kind)) return c.json({ error: "Invalid item kind" }, 400);
  const filters = flipFilters(c.req.query());
  if (!filters) return c.json({ error: "Invalid filters" }, 400);
  try {
    const observation = await getObservation(region);
    if (!observation) return c.json({ rows: [], choices: null });
    const sales = await getSales(region);
    const { rows, choices } = await filterFlips(await findRealmFlips({ regionId: region, connectedRealmId, observationKey: observation.key, direction, ownRealmIds, kind: kind as FlipKind | undefined, sales }), filters);
    const flips = await describeVariants(rows.slice(0, 200));
    const summaries = await getItemSummaries(flips.map((flip) => flip.itemId));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ rows: flips.map(({ itemId, ...flip }) => ({ item: summaries.get(itemId)!, ...flip, sales: sales.items.get(itemId) ?? null })), choices });
  } catch (error) {
    console.error("[Market] Failed to find realm flips:", error);
    return c.json({ error: "Failed to load realm flips" }, 500);
  }
});

// ─── GET /time-flips — Buy at one hour of the day, sell at another ──

marketRoutes.get("/time-flips", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const filters = flipFilters(c.req.query());
  if (!filters) return c.json({ error: "Invalid filters" }, 400);
  try {
    const analytics = await getMarketAnalytics(region);
    if (!analytics) return c.json({ days: 0, flips: [], choices: null });
    const { days, flips } = findTimeFlips(analytics, await getSales(region));
    const { rows, choices } = await filterFlips(flips, filters);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ days, flips: await withItems(rows, analytics), choices });
  } catch (error) {
    console.error("[Market] Failed to find time-of-day flips:", error);
    return c.json({ error: "Failed to load time-of-day flips" }, 500);
  }
});

// ─── GET /price-moves — Buy now, sell when it should be dearest ─────

marketRoutes.get("/price-moves", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const sell = c.req.query("sell") || "any";
  if (!isSellWindow(sell)) return c.json({ error: "Invalid time to sell" }, 400);
  const filters = flipFilters(c.req.query());
  if (!filters) return c.json({ error: "Invalid filters" }, 400);
  try {
    const analytics = await getMarketAnalytics(region);
    if (!analytics) return c.json({ days: 0, moves: [], choices: null, week: null });
    const { days, moves } = await findPriceMoves(analytics, await getSales(region), sell);
    const [{ rows, choices }, week] = await Promise.all([filterFlips(moves, filters), weekRhythm(analytics, filters.category, filters.subcategory)]);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ days, moves: await withItems(rows.slice(0, 150), analytics), choices, week });
  } catch (error) {
    console.error("[Market] Failed to forecast prices:", error);
    return c.json({ error: "Failed to load price forecasts" }, 500);
  }
});

// ─── GET /gear-flips — Forever gear below what it should sell for ───

marketRoutes.get("/gear-flips", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  if (game.id !== "forever") return c.json({ error: "Only WoW Forever has gear flips" }, 404);
  const filters = flipFilters(c.req.query());
  if (!filters) return c.json({ error: "Invalid filters" }, 400);
  try {
    const sales = await getSales(region);
    const found = await findGearFlips(region, sales);
    const { rows, choices } = await filterFlips(found.flips, filters);
    const flips = rows.slice(0, 200);
    const summaries = await getItemSummaries(flips.map((flip) => flip.itemId));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ days: sales.days, flips: flips.map(({ itemId, ...flip }) => ({ item: summaries.get(itemId)!, ...flip })), choices, endings: found.endings, levels: LEVEL_RANGES });
  } catch (error) {
    console.error("[Market] Failed to find gear flips:", error);
    return c.json({ error: "Failed to load gear flips" }, 500);
  }
});

// ─── GET /disenchant — Forever gear below the price of its materials ─

marketRoutes.get("/disenchant", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  if (game.id !== "forever") return c.json({ error: "Only WoW Forever has disenchanting deals" }, 404);
  const filters = flipFilters(c.req.query());
  if (!filters) return c.json({ error: "Invalid filters" }, 400);
  try {
    const analytics = await getMarketAnalytics(region);
    const { rows, choices } = await filterFlips(analytics ? await findDisenchantFlips(region, analytics) : [], filters);
    const flips = rows.slice(0, 200);
    const summaries = await getItemSummaries(flips.map((flip) => flip.itemId));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ rows: flips.map(({ itemId, ...flip }) => ({ item: summaries.get(itemId)!, ...flip })), choices });
  } catch (error) {
    console.error("[Market] Failed to find disenchanting deals:", error);
    return c.json({ error: "Failed to load disenchanting deals" }, 500);
  }
});

// ─── GET /token — WoW Token price since it is recorded ──────────────

marketRoutes.get("/token", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  try {
    c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=3600");
    return c.json(await getTokenHistory(region));
  } catch (error) {
    console.error("[Market] Failed to load token prices:", error);
    return c.json({ error: "Failed to load token prices" }, 500);
  }
});

// ─── GET /totals — What is listed and traded per day, by type ───────

marketRoutes.get("/totals", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const { type, category, subcategory, rarity } = c.req.query();
  if (type && type !== "all" && type !== "commodity" && type !== "realm") return c.json({ error: "Invalid item type" }, 400);
  if (rarity && !/^[0-8]$/.test(rarity)) return c.json({ error: "Invalid rarity" }, 400);
  if (subcategory && !category) return c.json({ error: "A category is required" }, 400);
  try {
    const totals = await getMarketTotals({ regionId: region, market: type === "all" || !type ? undefined : type as Market,
      category: category || undefined, subcategory: subcategory || undefined, rarity: rarity ? Number(rarity) : undefined });
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(totals);
  } catch (error) {
    console.error("[Market] Failed to total the market:", error);
    return c.json({ error: "Failed to load market totals" }, 500);
  }
});

export default marketRoutes;
