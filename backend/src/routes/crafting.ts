import { isDatabaseId, requestRegion } from "./validation";
import { Hono, type Context } from "hono";
import { cheapestCrafts, getRealmRecipes, materialUses } from "../services/craft-costs";
import { concentrationUses, rankCrafts } from "../services/crafting-ranking";
import { catalogItem } from "../services/item-catalog";
import { getItemSummaries, type ItemSummary } from "../services/item-summaries";
import { concentrationOf, trainingOf, type RecipeTraining } from "../services/recipe-details";
import { getMarketAnalytics, getObservation, type MarketAnalytics } from "../services/market-analytics";
import { isHistoryRange } from "../services/market-history";
import { getRecipeHistory } from "../services/recipe-history";
import { getProfessionRecipeValuations, getRecipeValuation, getRecipeValuations, RecipeNotFoundError, type RecipeScenario } from "../services/recipe-valuation";

const craftingRoutes = new Hono();

function withTeacher(training: RecipeTraining | undefined, teachers: Map<number, ItemSummary>, analytics: MarketAnalytics | null) {
  if (!training) return null;
  const { taughtBy, ...rest } = training;
  const item = taughtBy && teachers.get(taughtBy.itemId);
  return { ...rest, taughtBy: item ? { item, skill: taughtBy.skill, price: analytics?.stats.get(taughtBy.itemId)?.price ?? null } : null };
}

/** Adds icons and how the output trades, which valuations themselves do not need. */
async function withMarketContext<T extends { recipeId: number; scenarios: RecipeScenario[] }>(valuations: T[], region: string) {
  const analytics = await getMarketAnalytics(region);
  const training = new Map(valuations.flatMap(({ recipeId }) => { const known = trainingOf(recipeId); return known ? [[recipeId, known]] : []; }));
  const teachers = await getItemSummaries([...training.values()].flatMap(({ taughtBy }) => taughtBy?.itemId ?? []));
  return valuations.map((valuation) => ({
    ...valuation,
    concentration: concentrationOf(valuation.recipeId),
    training: withTeacher(training.get(valuation.recipeId), teachers, analytics),
    scenarios: valuation.scenarios.map((scenario) => {
      const stats = scenario.outputItemId === null ? undefined : analytics?.stats.get(scenario.outputItemId);
      return {
        ...scenario,
        outputIcon: scenario.outputItemId === null ? null : catalogItem(scenario.outputItemId)?.icon ?? null,
        outputMarket: stats ? { market: stats.market, typical: stats.typical, change7d: stats.change7d, movedPerDay: stats.movedPerDay, spark: stats.spark } : null,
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

/** Prices of every recipe on one realm, or an answer that says what is missing. */
async function realmRecipes(c: Context) {
  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const connectedRealmId = Number(c.req.query("connectedRealmId"));
  if (!isDatabaseId(connectedRealmId)) return c.json({ error: "A connected realm is required" }, 400);
  const [observation, analytics] = await Promise.all([getObservation(region), getMarketAnalytics(region)]);
  return { recipes: await getRealmRecipes(region, connectedRealmId, observation?.key ?? ""), analytics };
}

// ─── GET /concentration — What each point of concentration earns ────

craftingRoutes.get("/concentration", async (c) => {
  try {
    const found = await realmRecipes(c);
    if (found instanceof Response) return found;
    const uses = concentrationUses(found.recipes, found.analytics);
    const summaries = await getItemSummaries(uses.map((use) => use.outputItemId));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(uses.map(({ outputItemId, ...use }) => ({ item: summaries.get(outputItemId)!, ...use })));
  } catch (error) {
    console.error("[Crafting] Error ranking concentration:", error);
    return c.json({ error: "Failed to rank concentration" }, 500);
  }
});

// ─── GET /costs — Crafting some items instead of buying them ────────

craftingRoutes.get("/costs", async (c) => {
  const ids = [...new Set((c.req.query("ids") ?? "").split(",").map(Number))];
  if (ids.length > 200 || !ids.every(isDatabaseId)) return c.json({ error: "Provide between 1 and 200 valid item IDs" }, 400);
  try {
    const found = await realmRecipes(c);
    if (found instanceof Response) return found;
    const costs = cheapestCrafts(found.recipes);
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(Object.fromEntries(ids.flatMap((id) => { const cost = costs.get(id); return cost ? [[id, cost]] : []; })));
  } catch (error) {
    console.error("[Crafting] Error pricing crafted materials:", error);
    return c.json({ error: "Failed to load crafting costs" }, 500);
  }
});

// ─── GET /uses/:itemId — What a material is worth in each recipe ────

craftingRoutes.get("/uses/:itemId", async (c) => {
  const itemId = Number(c.req.param("itemId"));
  if (!isDatabaseId(itemId)) return c.json({ error: "Invalid item ID" }, 400);
  try {
    const found = await realmRecipes(c);
    if (found instanceof Response) return found;
    const uses = materialUses(found.recipes, itemId, found.analytics).slice(0, 100);
    const summaries = await getItemSummaries(uses.map((use) => use.outputItemId));
    c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return c.json(uses.map(({ outputItemId, ...use }) => ({ item: summaries.get(outputItemId)!, ...use })));
  } catch (error) {
    console.error(`[Crafting] Error valuing uses of item ${itemId}:`, error);
    return c.json({ error: "Failed to load recipes" }, 500);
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
