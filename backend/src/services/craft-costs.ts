import type { MarketAnalytics } from "./market-analytics";
import { AUCTION_CUT } from "./profit-policy";
import { getAllRecipeValuations, type RecipeValuation } from "./recipe-valuation";

export interface CraftCost {
  recipeId: number;
  recipeName: string;
  professionName: string;
  scenarioKey: string;
  /** Units one craft makes. */
  outputQuantity: number;
  /** Materials for one unit at the lowest prices. */
  unitCost: number;
}

/** The cheapest way to craft every item, from the recipes that need no concentration. */
export function cheapestCrafts(recipes: readonly RecipeValuation[]): Map<number, CraftCost> {
  const costs = new Map<number, CraftCost>();
  for (const { recipeId, recipeName, professionName, qualityTierType, scenarios } of recipes) {
    for (const { scenarioKey, isSalvage, reagentRank, outputRank, outputItemId, outputQuantity, cost } of scenarios) {
      const plain = qualityTierType === "none" ? reagentRank === 1 && outputRank === 1 : reagentRank === outputRank;
      if (isSalvage || !plain || outputItemId === null || !cost.totalCost) continue;
      const unitCost = Math.ceil(cost.totalCost / outputQuantity);
      if (unitCost < (costs.get(outputItemId)?.unitCost ?? Infinity)) costs.set(outputItemId, { recipeId, recipeName, professionName, scenarioKey, outputQuantity, unitCost });
    }
  }
  return costs;
}

export interface MaterialUse {
  recipeId: number;
  recipeName: string;
  professionName: string;
  outputItemId: number;
  /** Units of the material in one craft. */
  quantity: number;
  /** What one unit brings after the other materials and the auction cut, going by the lower of the current and the usual price. */
  worth: number;
  soldPerDay: number | null;
}

/** What one unit of a material is worth in every recipe that uses it, best first. */
export function materialUses(recipes: readonly RecipeValuation[], itemId: number, analytics: MarketAnalytics | null): MaterialUse[] {
  return recipes.flatMap(({ recipeId, recipeName, professionName, qualityTierType, scenarios }): MaterialUse[] => {
    const uses = scenarios.flatMap(({ isSalvage, reagentRank, outputRank, outputItemId, outputQuantity, outputTotalPrice, cost }): MaterialUse[] => {
      const plain = qualityTierType === "none" || isSalvage || reagentRank === outputRank;
      const own = cost.reagents.filter((reagent) => reagent.itemId === itemId);
      if (!plain || !own.length || outputItemId === null || outputItemId === itemId || outputTotalPrice === null || cost.totalCost === null) return [];
      const quantity = own.reduce((sum, reagent) => sum + reagent.quantity, 0);
      const others = cost.totalCost - own.reduce((sum, reagent) => sum + (reagent.totalPrice ?? 0), 0);
      const stats = analytics?.stats.get(outputItemId);
      const income = Math.min(outputTotalPrice, stats?.typical ? stats.typical * outputQuantity : Infinity) * (1 - AUCTION_CUT);
      return [{ recipeId, recipeName, professionName, outputItemId, quantity, worth: Math.floor((income - others) / quantity), soldPerDay: stats?.movedPerDay ?? null }];
    });
    return uses.sort((a, b) => b.worth - a.worth).slice(0, 1);
  }).sort((a, b) => b.worth - a.worth);
}

const CACHE_SIZE = 20;
const cache = new Map<string, Promise<RecipeValuation[]>>();

/** Every recipe valued on one realm, kept until prices are refreshed. */
export function getRealmRecipes(regionId: string, connectedRealmId: number, observationKey: string): Promise<RecipeValuation[]> {
  const key = `${regionId}:${connectedRealmId}:${observationKey}`;
  let recipes = cache.get(key);
  if (!recipes) {
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    cache.set(key, recipes = getAllRecipeValuations(regionId, connectedRealmId));
    recipes.catch(() => cache.delete(key));
  }
  return recipes;
}
