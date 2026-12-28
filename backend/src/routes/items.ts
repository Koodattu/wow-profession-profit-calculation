import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { items } from "../db/schema";
import { getCurrentRealmComparison } from "../services/current-market";
import { browseItems, getItemFilterOptions, parseItemFilters } from "../services/item-browser";
import { getItemMarketHistory, isHistoryRange, type MarketHistoryType } from "../services/market-history";
import { getItemInsights } from "../services/item-insights";
import { withIcon } from "../services/item-summaries";
import { getGearListings, getGearVariants } from "../services/gear-market";
import { getMarketAnalytics, getObservation } from "../services/market-analytics";
import { getSales } from "../services/sales";
import { getListedPets } from "../services/pet-market";
import { getCommodityDepths } from "../services/commodity-depth";
import { ACTIVE_REGIONS, REGIONS } from "../config/regions";
import { game } from "../config/game";
import { isDatabaseId, requestRegion } from "./validation";

const itemRoutes = new Hono();

itemRoutes.get("/filters", async (c) => {
  try {
    const options = await getItemFilterOptions();
    c.header("Cache-Control", "public, max-age=300");
    return c.json(options);
  } catch (error) {
    console.error("[Items] Error loading filter options:", error);
    return c.json({ error: "Could not load filter options" }, 500);
  }
});

itemRoutes.get("/pets", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const realm = c.req.query("connectedRealmId");
  const connectedRealmId = realm ? Number(realm) : undefined;
  if (realm && !isDatabaseId(connectedRealmId)) return c.json({ error: "Invalid connected realm ID" }, 400);
  try {
    const observation = await getObservation(region);
    const pets = await getListedPets(region, observation?.key ?? "");
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ pets: pets.map(({ prices, ...pet }) => ({ ...pet, price: connectedRealmId === undefined ? null : prices.get(connectedRealmId) ?? null })) });
  } catch (error) {
    console.error("[Items] Error loading pets:", error);
    return c.json({ error: "Could not load pets" }, 500);
  }
});

// ─── GET /depth — What several units really cost ───────────────────

itemRoutes.get("/depth", async (c) => {
  const ids = [...new Set((c.req.query("ids") ?? "").split(",").map(Number))];
  if (ids.length > 200 || !ids.every(isDatabaseId)) return c.json({ error: "Provide between 1 and 200 valid item IDs" }, 400);
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  try {
    const depth = await getCommodityDepths(region);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json({ observedAt: depth?.observedAt ?? null, items: Object.fromEntries(ids.flatMap((id) => { const known = depth?.depths.get(id); return known ? [[id, known]] : []; })) });
  } catch (error) {
    console.error("[Items] Error loading listings by price:", error);
    return c.json({ error: "Could not load listings" }, 500);
  }
});

// ─── GET /:itemId/houses — One item in every Forever auction house ──

itemRoutes.get("/:itemId/houses", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  if (!isDatabaseId(itemId)) return c.json({ error: "Invalid item ID" }, 400);
  if (game.id !== "forever") return c.json({ error: "Only WoW Forever has separate auction houses" }, 404);
  try {
    const houses = await Promise.all(ACTIVE_REGIONS.map(async (id) => {
      const [analytics, sales] = await Promise.all([getMarketAnalytics(id), getSales(id)]);
      const stats = analytics?.stats.get(itemId);
      return { id, name: REGIONS[id]!.name, price: stats?.price ?? null, typical: stats?.typical ?? null, quantity: stats?.quantity ?? 0,
        soldPerDay: sales.items.get(itemId)?.soldPerDay ?? stats?.movedPerDay ?? null };
    }));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(houses);
  } catch (error) {
    console.error(`[Items] Error comparing houses for item ${itemId}:`, error);
    return c.json({ error: "Could not load the other auction houses" }, 500);
  }
});

itemRoutes.get("/:itemId/variants", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  if (!isDatabaseId(itemId)) return c.json({ error: "Invalid item ID" }, 400);
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  try {
    const result = await getGearVariants(itemId, c.req.query("pet"), region);
    c.header("Cache-Control", "public, max-age=30");
    return c.json(result);
  } catch (error) {
    console.error("[Items] Error loading gear versions:", error);
    return c.json({ error: "Could not load item versions" }, 500);
  }
});

itemRoutes.get("/:itemId/listings", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  const realmId = Number(c.req.query("connectedRealmId"));
  const variantKey = c.req.query("variant") ?? "";
  const page = Number(c.req.query("page") ?? 1);
  if (!isDatabaseId(itemId) || !isDatabaseId(realmId)
    || !/^(base|[a-f0-9]{32})$/.test(variantKey) || !Number.isInteger(page) || page < 1 || page > 5_000) {
    return c.json({ error: "Invalid listing filters" }, 400);
  }
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  try {
    const result = await getGearListings(itemId, realmId, variantKey, page, region);
    c.header("Cache-Control", "public, max-age=15");
    return c.json(result);
  } catch (error) {
    console.error("[Items] Error loading gear listings:", error);
    return c.json({ error: "Could not load auction listings" }, 500);
  }
});

// ─── GET / — List all items with latest prices ─────────────────────

itemRoutes.get("/", async (c) => {
  let query;
  try { query = parseItemFilters(c.req.query()); }
  catch (error) { return c.json({ error: (error as Error).message }, 400); }
  try {
    const result = await browseItems(query);
    c.header("Cache-Control", query.search ? "public, max-age=15" : "public, max-age=30, stale-while-revalidate=120");
    return c.json(result);
  } catch (err) {
    console.error("[Items] Error listing items:", err);
    return c.json({ error: "Failed to list items" }, 500);
  }
});

// ─── GET /:itemId — Item metadata ───────────────────────────────────

itemRoutes.get("/:itemId", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  if (!isDatabaseId(itemId)) return c.json({ error: "Invalid item ID" }, 400);

  const [item] = await db.select().from(items).where(eq(items.id, itemId)).limit(1);

  if (!item) return c.json({ error: "Item not found" }, 404);
  return c.json(withIcon(item));
});

// ─── GET /:itemId/insights — Statistics and crafting links ──────────

itemRoutes.get("/:itemId/insights", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  if (!isDatabaseId(itemId)) return c.json({ error: "Invalid item ID" }, 400);
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  try {
    const [item] = await db.select({ name: items.name }).from(items).where(eq(items.id, itemId)).limit(1);
    if (!item) return c.json({ error: "Item not found" }, 404);
    const insights = await getItemInsights(region, itemId, item.name);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(insights);
  } catch (error) {
    console.error(`[Items] Error loading insights for item ${itemId}:`, error);
    return c.json({ error: "Failed to load item insights" }, 500);
  }
});

// ─── GET /:itemId/prices — Price history ────────────────────────────

itemRoutes.get("/:itemId/prices", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  if (!isDatabaseId(itemId)) return c.json({ error: "Invalid item ID" }, 400);

  const rangeQuery = c.req.query("range") || "24h";
  if (!isHistoryRange(rangeQuery)) return c.json({ error: "Invalid history range" }, 400);
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const typeQuery = c.req.query("type") || "auto";
  if (!["auto", "commodity", "realm"].includes(typeQuery)) return c.json({ error: "Invalid market history type" }, 400);
  const connectedRealmIdQuery = c.req.query("connectedRealmId");
  const connectedRealmId = connectedRealmIdQuery ? Number(connectedRealmIdQuery) : undefined;
  if (connectedRealmIdQuery && !isDatabaseId(connectedRealmId)) {
    return c.json({ error: "Invalid connected realm ID" }, 400);
  }

  try {
    return c.json(
      await getItemMarketHistory(itemId, region, rangeQuery, typeQuery as MarketHistoryType, connectedRealmId),
    );
  } catch (err) {
    console.error(`[Items] Error fetching prices for item ${itemId}:`, err);
    return c.json({ error: "Failed to fetch price data" }, 500);
  }
});

// ─── GET /:itemId/realm-prices — Per-realm current snapshot ─────────

itemRoutes.get("/:itemId/realm-prices", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  if (!isDatabaseId(itemId)) return c.json({ error: "Invalid item ID" }, 400);

  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);

  try {
    const data = (await getCurrentRealmComparison(region, itemId)).map((row) => ({
      realm_id: row.connectedRealmId,
      realm_name: row.connectedRealmName,
      min_buyout: row.quote.minPrice,
      avg_buyout: row.quote.avgPrice,
      total_quantity: row.quote.totalQuantity,
      variant_count: row.quote.variantCount ?? 0,
      observed_at: row.quote.observedAt,
    }));

    return c.json(data);
  } catch (err) {
    console.error(`[Items] Error fetching realm prices for item ${itemId}:`, err);
    return c.json({ error: "Failed to fetch realm price data" }, 500);
  }
});

export default itemRoutes;
