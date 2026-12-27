import { isDatabaseId, requestRegion } from "./validation";
import { Hono } from "hono";
import { rankCrafts } from "../services/crafting-ranking";
import { catalogItem } from "../services/item-catalog";
import { getItemSummaries } from "../services/item-summaries";
import { getMarketAnalytics, getObservation } from "../services/market-analytics";
import { isHistoryRange } from "../services/market-history";
import { getRecipeHistory } from "../services/recipe-history";
import { getProfessionRecipeValuations, getRecipeValuation, getRecipeValuations, RecipeNotFoundError, type RecipeScenario } from "../services/recipe-valuation";

const craftingRoutes = new Hono();

/** Adds icons and how the output trades, which valuations themselves do not need. */
async function withMarketContext<T extends { scenarios: RecipeScenario[] }>(valuations: T[], region: string) {
  const analytics = await getMarketAnalytics(region);
  return valuations.map((valuation) => ({
    ...valuation,
    scenarios: valuation.scenarios.map((scenario) => {
      const stats = scenario.outputItemId === null ? undefined : analytics?.stats.get(scenario.outputItemId);
      return {
        ...scenario,
        outputIcon: scenario.outputItemId === null ? null : catalogItem(scenario.outputItemId)?.icon ?? null,
        outputMarket: stats ? { typical: stats.typical, change7d: stats.change7d, movedPerDay: stats.movedPerDay, spark: stats.spark } : null,
        cost: { ...scenario.cost, reagents: scenario.cost.reagents.map((reagent) => ({ ...reagent, icon: catalogItem(reagent.itemId)?.icon ?? null })) },
      };
    }),
  }));
}

// ─── GET /best — Profitable recipes of every profession ─────────────

craftingRoutes.get("/best", async (c) => {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const connectedRealmId = Number(c.req.query("connectedRealmId"));
  if (!isDatabaseId(connectedRealmId)) return c.json({ error: "A connected realm is required" }, 400);
  try {
    const observation = await getObservation(region);
    const crafts = await rankCrafts(region, connectedRealmId, observation?.key ?? "", await getMarketAnalytics(region));
    const summaries = await getItemSummaries(crafts.map((craft) => craft.outputItemId));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(crafts.map(({ outputItemId, ...craft }) => ({ item: summaries.get(outputItemId)!, ...craft })));
  } catch (error) {
    console.error("[Crafting] Error ranking crafts:", error);
    return c.json({ error: "Failed to rank crafts" }, 500);
  }
});

// One bounded read for a browser's craft plan. Missing catalog recipes are omitted.
craftingRoutes.get("/recipes", async (c) => {
  const rawIds = c.req.query("ids")?.split(",") ?? [];
  if (rawIds.length === 0 || rawIds.length > 50 || rawIds.some((id) => !/^\d+$/.test(id) || !isDatabaseId(Number(id)))) {
    return c.json({ error: "Provide between 1 and 50 valid recipe IDs" }, 400);
  }
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const connectedRealmId = Number(c.req.query("connectedRealmId"));
  if (!isDatabaseId(connectedRealmId)) return c.json({ error: "A connected realm is required" }, 400);

  try {
    return c.json(await withMarketContext(await getRecipeValuations([...new Set(rawIds.map(Number))], region, connectedRealmId), region));
  } catch (err) {
    console.error("[Crafting] Error computing recipe batch:", err);
    return c.json({ error: "Failed to compute crafting costs" }, 500);
  }
});

// ─── GET /professions/:professionId — All recipes with costs ────────

craftingRoutes.get("/professions/:professionId", async (c) => {
  const professionId = Number(c.req.param("professionId"));
  if (!isDatabaseId(professionId)) return c.json({ error: "Invalid profession ID" }, 400);

  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const connectedRealmIdQuery = c.req.query("connectedRealmId");
  const connectedRealmId = connectedRealmIdQuery ? Number(connectedRealmIdQuery) : undefined;
  if (connectedRealmIdQuery && !isDatabaseId(connectedRealmId)) {
    return c.json({ error: "Invalid connected realm ID" }, 400);
  }

  try {
    const results = await getProfessionRecipeValuations(professionId, region, connectedRealmId);
    return c.json(await withMarketContext(results, region));
  } catch (err) {
    console.error(`[Crafting] Error computing costs for profession ${professionId}:`, err);
    return c.json({ error: "Failed to compute crafting costs" }, 500);
  }
});

// ─── GET /recipes/:recipeId/history — Aligned scenario history ───────

craftingRoutes.get("/recipes/:recipeId/history", async (c) => {
  const recipeId = Number(c.req.param("recipeId"));
  if (!isDatabaseId(recipeId)) return c.json({ error: "Invalid recipe ID" }, 400);

  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const rangeQuery = c.req.query("range") || "24h";
  if (!isHistoryRange(rangeQuery)) return c.json({ error: "Invalid history range" }, 400);
  const connectedRealmId = Number(c.req.query("connectedRealmId"));
  if (!isDatabaseId(connectedRealmId)) {
    return c.json({ error: "A connected realm is required" }, 400);
  }

  try {
    const result = await getRecipeHistory(recipeId, region, connectedRealmId, rangeQuery);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(result);
  } catch (err) {
    if (err instanceof RecipeNotFoundError) return c.json({ error: "Recipe not found" }, 404);
    console.error(`[Crafting] Error building history for recipe ${recipeId}:`, err);
    return c.json({ error: "Failed to build recipe history" }, 500);
  }
});

// ─── GET /recipes/:recipeId — Single recipe cost breakdown ──────────

craftingRoutes.get("/recipes/:recipeId", async (c) => {
  const recipeId = Number(c.req.param("recipeId"));
  if (!isDatabaseId(recipeId)) return c.json({ error: "Invalid recipe ID" }, 400);

  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const connectedRealmIdQuery = c.req.query("connectedRealmId");
  const connectedRealmId = connectedRealmIdQuery ? Number(connectedRealmIdQuery) : undefined;
  if (connectedRealmIdQuery && !isDatabaseId(connectedRealmId)) {
    return c.json({ error: "Invalid connected realm ID" }, 400);
  }

  try {
    const result = await getRecipeValuation(recipeId, region, connectedRealmId);
    return c.json((await withMarketContext([result], region))[0]);
  } catch (err) {
    if (err instanceof RecipeNotFoundError) return c.json({ error: "Recipe not found" }, 404);
    console.error(`[Crafting] Error computing cost for recipe ${recipeId}:`, err);
    return c.json({ error: "Failed to compute recipe cost" }, 500);
  }
});

export default craftingRoutes;
