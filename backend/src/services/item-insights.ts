import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { items } from "../db/schema";
import { catalogItem, vendorBuyPrice } from "./item-catalog";
import { withIcon } from "./item-summaries";
import { getMarketAnalytics } from "./market-analytics";
import { reversionRate } from "./market-insights";
import { getSales } from "./sales";

interface RecipeLink extends Record<string, unknown> {
  recipeId: number;
  recipeName: string;
  professionName: string;
  outputItemId: number | null;
  itemQuality: number | null;
}

/** Everything the item page shows beside its price history. */
export async function getItemInsights(regionId: string, itemId: number, name: string) {
  const [analytics, sales, ranks, craftedBy, usedIn] = await Promise.all([
    getMarketAnalytics(regionId),
    getSales(regionId),
    db.select({ id: items.id, name: items.name, itemQuality: items.itemQuality, qualityRank: items.qualityRank })
      .from(items).where(and(eq(items.name, name), ne(items.id, itemId), isNotNull(items.qualityRank))).orderBy(items.qualityRank),
    db.execute<RecipeLink>(sql`
      SELECT r.id AS "recipeId", r.name AS "recipeName", p.name AS "professionName", r.output_item_id AS "outputItemId", o.item_quality AS "itemQuality"
      FROM recipes r JOIN professions p ON p.id = r.profession_id LEFT JOIN items o ON o.id = r.output_item_id
      WHERE r.output_item_id = ${itemId} OR r.id IN (SELECT recipe_id FROM recipe_output_qualities WHERE item_id = ${itemId})
      ORDER BY r.name
    `),
    db.execute<RecipeLink>(sql`
      SELECT r.id AS "recipeId", r.name AS "recipeName", p.name AS "professionName", r.output_item_id AS "outputItemId", o.item_quality AS "itemQuality"
      FROM recipes r JOIN professions p ON p.id = r.profession_id LEFT JOIN items o ON o.id = r.output_item_id
      WHERE r.id IN (
        SELECT s.recipe_id FROM recipe_reagent_slots s JOIN recipe_reagent_slot_options so ON so.slot_id = s.id
        WHERE so.item_id = ${itemId} AND (s.reagent_type <> 3 OR s.required)
      )
      ORDER BY p.name, r.name
    `),
  ]);
  const stats = analytics?.stats.get(itemId) ?? null;
  const recipe = (row: RecipeLink) => ({ ...row, icon: row.outputItemId === null ? null : catalogItem(row.outputItemId)?.icon ?? null });
  return {
    stats,
    sales: sales.items.get(itemId) ?? null,
    reversion: analytics && stats?.market === "commodity" && stats.steady && stats.deviation !== null ? reversionRate(analytics, stats.deviation) : null,
    vendorSell: catalogItem(itemId)?.vendorSell || null,
    vendorBuy: vendorBuyPrice(itemId),
    ranks: ranks.map((rank) => ({ ...withIcon(rank), price: analytics?.stats.get(rank.id)?.price ?? null })),
    craftedBy: craftedBy.map(recipe),
    usedIn: usedIn.map(recipe),
  };
}
