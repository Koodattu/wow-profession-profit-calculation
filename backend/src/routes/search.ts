import { Hono } from "hono";
import { and, eq, ilike, sql, type AnyColumn } from "drizzle-orm";
import { db } from "../db";
import { items, recipes, professions } from "../db/schema";
import { catalogItem } from "../services/item-catalog";
import { withIcon } from "../services/item-summaries";
import { getMarketAnalytics } from "../services/market-analytics";
import { requestRegion } from "./validation";

const searchRoutes = new Hono();

function escapeLike(s: string): string {
  return s.replace(/[%_\\]/g, "\\$&");
}

// ─── GET / — Unified search across items and recipes ────────────────

searchRoutes.get("/", async (c) => {
  const q = c.req.query("q");
  if (!q) return c.json({ error: "Search query 'q' is required" }, 400);
  if (q.length > 100) return c.json({ error: "Search must be 100 characters or fewer" }, 400);

  const region = requestRegion(c);
  if (!region) return c.json({ error: "Unknown region" }, 400);
  const words = q.trim().split(/\s+/).map(escapeLike);
  const matches = (column: AnyColumn) => and(...words.map((word) => ilike(column, `%${word}%`)));
  const prefixFirst = (column: AnyColumn) => sql`(${column} ILIKE ${`${escapeLike(q.trim())}%`}) DESC`;

  try {
    // Search items by name
    const matchedItems = await db
      .select({
        id: items.id,
        name: items.name,
        itemQuality: items.itemQuality,
        qualityRank: items.qualityRank,
        isReagent: items.isReagent,
        isCraftedOutput: items.isCraftedOutput,
      })
      .from(items)
      .where(matches(items.name))
      .orderBy(prefixFirst(items.name), items.name, items.qualityRank)
      .limit(200);
    // Names repeat across fifteen years of items. The traded one is usually meant.
    const analytics = await getMarketAnalytics(region);
    const turnover = (id: number) => analytics?.stats.get(id)?.turnover ?? 0;
    matchedItems.sort((a, b) => turnover(b.id) - turnover(a.id));

    // Search recipes by name, with profession info
    const matchedRecipes = await db
      .select({
        id: recipes.id,
        name: recipes.name,
        outputItemId: recipes.outputItemId,
        professionId: recipes.professionId,
        professionName: professions.name,
      })
      .from(recipes)
      .innerJoin(professions, eq(recipes.professionId, professions.id))
      .where(matches(recipes.name))
      .orderBy(prefixFirst(recipes.name), recipes.name)
      .limit(20);

    return c.json({
      items: matchedItems.slice(0, 20).map((item) => ({ ...withIcon(item), price: analytics?.stats.get(item.id)?.price ?? null })),
      recipes: matchedRecipes.map((recipe) => ({ ...recipe, icon: recipe.outputItemId === null ? null : catalogItem(recipe.outputItemId)?.icon ?? null })),
    });
  } catch (err) {
    console.error(`[Search] Error searching for "${q}":`, err);
    return c.json({ error: "Search failed" }, 500);
  }
});

export default searchRoutes;
