import { game } from "../config/game";
import type { MarketAnalytics } from "./market-analytics";
import { AUCTION_CUT, calculateNetProfit } from "./profit-policy";
import { getRealmRecipes } from "./craft-costs";
import { concentrationOf, type Concentration } from "./recipe-details";
import type { RecipeScenario, RecipeValuation } from "./recipe-valuation";

// A crafter who supplies more than this share would push the price down.
const MARKET_SHARE = 0.05;
const CACHE_SIZE = 20;

export interface CraftOpportunity {
  recipeId: number;
  recipeName: string;
  professionId: number;
  professionName: string;
  outputItemId: number;
  outputQuantity: number;
  reagentRank: number;
  outputRank: number;
  hasRanks: boolean;
  cost: number;
  /** Lowest listing now, for one craft. */
  revenue: number;
  netProfit: number;
  margin: number;
  /** Profit if the output returned to its usual price. */
  usualProfit: number | null;
  /** The lower of the two profits, so one odd listing does not lead the ranking. */
  dependable: number;
  soldPerDay: number | null;
  /** Units a crafter would compete with. */
  listed: number | null;
  /** Net profit per day from supplying a small share of what the market moves. */
  potential: number | null;
}

function evaluate(recipe: RecipeValuation, scenario: RecipeScenario, analytics: MarketAnalytics | null): CraftOpportunity | null {
  const netProfit = calculateNetProfit(scenario.outputTotalPrice, scenario.cost.totalCost);
  if (netProfit === null || netProfit < game.minCraftProfit || scenario.outputItemId === null || !scenario.cost.totalCost) return null;
  const stats = analytics?.stats.get(scenario.outputItemId);
  const cost = scenario.cost.totalCost;
  const usualProfit = stats?.typical ? Math.floor(stats.typical * scenario.outputQuantity * (1 - AUCTION_CUT)) - cost : null;
  // Retail counts gear over all realms, but a crafter sells on one.
  const local = stats?.market === "commodity" || game.id === "forever" ? stats : undefined;
  const soldPerDay = local?.movedPerDay ?? null;
  const dependable = Math.min(netProfit, usualProfit ?? netProfit);
  return {
    recipeId: recipe.recipeId, recipeName: recipe.recipeName, professionId: recipe.professionId, professionName: recipe.professionName,
    outputItemId: scenario.outputItemId, outputQuantity: scenario.outputQuantity,
    reagentRank: scenario.reagentRank, outputRank: scenario.outputRank, hasRanks: recipe.qualityTierType !== "none",
    cost, revenue: scenario.outputTotalPrice!, netProfit, margin: netProfit / cost, usualProfit, dependable, soldPerDay, listed: local?.quantity ?? null,
    potential: soldPerDay === null || !stats?.steady ? null : Math.round(dependable * Math.max(0, soldPerDay * MARKET_SHARE / scenario.outputQuantity)),
  };
}

/** A profit on something nobody bought lately is worth less than any that sells. */
const byPotential = (a: CraftOpportunity, b: CraftOpportunity) => Number(a.soldPerDay === 0) - Number(b.soldPerDay === 0) || (b.potential ?? -1) - (a.potential ?? -1) || b.dependable - a.dependable;

const cache = new Map<string, Promise<CraftOpportunity[]>>();

/** Every profitable recipe on one realm, most dependable daily profit first. */
export function rankCrafts(regionId: string, connectedRealmId: number, observationKey: string, analytics: MarketAnalytics | null): Promise<CraftOpportunity[]> {
  const key = `${regionId}:${connectedRealmId}:${observationKey}:${analytics?.observedAt.getTime() ?? 0}`;
  let ranking = cache.get(key);
  if (!ranking) {
    ranking = getRealmRecipes(regionId, connectedRealmId, observationKey).then((recipes) => recipes.flatMap((recipe) => {
      const options = recipe.scenarios
        // Reaching rank 2 with rank 1 reagents needs skill most crafters lack.
        .filter((scenario) => scenario.isSalvage || recipe.qualityTierType === "none" ? scenario.reagentRank === 1 && scenario.outputRank === 1 : scenario.reagentRank === scenario.outputRank)
        .flatMap((scenario) => evaluate(recipe, scenario, analytics) ?? []);
      return options.sort(byPotential).slice(0, 1);
    }).sort(byPotential));
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    cache.set(key, ranking);
    ranking.catch(() => cache.delete(key));
  }
  return ranking;
}

export interface ConcentrationUse {
  recipeId: number;
  recipeName: string;
  professionId: number;
  professionName: string;
  outputItemId: number;
  outputQuantity: number;
  cost: number;
  revenue: number;
  /** Net profit of the rank 2 craft made with rank 1 materials. */
  netProfit: number;
  /** What concentration adds over the best the same materials earn without it. */
  gain: number;
  soldPerDay: number | null;
  concentration: Concentration;
}

/** Crafts that concentration lifts to rank 2, for ranking by what each point earns. */
export function concentrationUses(recipes: readonly RecipeValuation[], analytics: MarketAnalytics | null): ConcentrationUse[] {
  return recipes.flatMap((recipe): ConcentrationUse[] => {
    const concentration = concentrationOf(recipe.recipeId);
    if (!concentration) return [];
    const scenario = (outputRank: 1 | 2) => recipe.scenarios.find((entry) => !entry.isSalvage && entry.reagentRank === 1 && entry.outputRank === outputRank);
    const [plain, lifted] = [scenario(1), scenario(2)];
    if (!lifted || lifted.outputItemId === null || !lifted.cost.totalCost || lifted.outputItemId === plain?.outputItemId) return [];
    const profitOf = (entry: RecipeScenario | undefined) => {
      if (!entry || entry.outputItemId === null || entry.outputTotalPrice === null) return null;
      // One dear listing is no price to count on.
      const usual = analytics?.stats.get(entry.outputItemId)?.typical;
      return calculateNetProfit(Math.min(entry.outputTotalPrice, usual ? Math.round(usual * entry.outputQuantity) : Infinity), entry.cost.totalCost);
    };
    const netProfit = profitOf(lifted);
    const gain = netProfit === null ? null : netProfit - Math.max(0, profitOf(plain) ?? 0);
    if (netProfit === null || gain === null || gain < game.minCraftProfit) return [];
    const stats = analytics?.stats.get(lifted.outputItemId);
    return [{
      recipeId: recipe.recipeId, recipeName: recipe.recipeName, professionId: recipe.professionId, professionName: recipe.professionName,
      outputItemId: lifted.outputItemId, outputQuantity: lifted.outputQuantity, cost: lifted.cost.totalCost, revenue: lifted.outputTotalPrice!,
      netProfit, gain, soldPerDay: stats?.market === "commodity" ? stats.movedPerDay : null, concentration,
    }];
  });
}
