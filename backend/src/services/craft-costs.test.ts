import { expect, test } from "bun:test";
import { cheapestCrafts, materialUses } from "./craft-costs";
import { concentrationUses } from "./crafting-ranking";
import type { MarketAnalytics } from "./market-analytics";
import { concentrationOf } from "./recipe-details";
import type { RecipeScenario, RecipeValuation } from "./recipe-valuation";

const ORE = 1;
const FLUX = 2;
const BAR = 10;
const FINE_BAR = 11;
const POTION_OF_RECKLESSNESS = 1230859;

const scenario = (reagentRank: 1 | 2, outputRank: 1 | 2, outputItemId: number, unitPrice: number, ore = 5): RecipeScenario => ({
  scenarioKey: `rank:${reagentRank}:${outputRank}`, reagentRank, outputRank, outputItemId, outputItemName: "Bar", outputItemQuality: 1,
  outputQuantity: 2, outputUnitPrice: unitPrice, outputTotalPrice: unitPrice * 2, profit: null,
  cost: { totalCost: ore * 100 + 50, reagentsComplete: true, reagents: [
    { slotIndex: 1, itemId: ORE, itemName: "Ore", itemQuality: 1, qualityRank: 1, quantity: ore, unitPrice: 100, totalPrice: ore * 100 },
    { slotIndex: 2, itemId: FLUX, itemName: "Flux", itemQuality: 1, qualityRank: null, quantity: 1, unitPrice: 50, totalPrice: 50 },
  ] },
});
const recipe = (recipeId: number, scenarios: RecipeScenario[], qualityTierType = "2rank"): RecipeValuation => ({
  recipeId, recipeName: `Recipe ${recipeId}`, qualityTierType, affectedByMulticraft: true, affectedByResourcefulness: true, professionId: 1, professionName: "Smithing", scenarios,
});
const usualPrice = (itemId: number, typical: number) => ({ stats: new Map([[itemId, { typical, market: "commodity", movedPerDay: 30 }]]) }) as unknown as MarketAnalytics;

test("the cheapest recipe prices a crafted material, and concentration does not count as cheap", () => {
  const costs = cheapestCrafts([recipe(1, [scenario(1, 1, BAR, 500), scenario(1, 2, FINE_BAR, 900)]), recipe(2, [scenario(1, 1, BAR, 500, 3)])]);
  expect(costs.get(BAR)).toMatchObject({ recipeId: 2, unitCost: 175 }); // (3 × 100 + 50) / 2
  expect(costs.has(FINE_BAR)).toBe(false);
});

test("a material is worth what the product brings after the cut and the other materials", () => {
  const [use] = materialUses([recipe(1, [scenario(1, 1, BAR, 500)])], ORE, null);
  expect(use).toMatchObject({ quantity: 5, worth: 180 }); // (1000 × 0.95 - 50) / 5
  const [usual] = materialUses([recipe(1, [scenario(1, 1, BAR, 500)])], ORE, usualPrice(BAR, 300));
  expect(usual).toMatchObject({ worth: 104, soldPerDay: 30 }); // One dear listing does not count: (600 × 0.95 - 50) / 5
});

test("concentration costs follow the game's curve", () => {
  const known = concentrationOf(POTION_OF_RECKLESSNESS);
  expect(known?.costs.at(-1)).toEqual({ skill: 1, points: 0 });
  expect(concentrationOf(1)).toBeNull();
});

test("concentration earns what rank 2 adds, not the whole profit", () => {
  const [use] = concentrationUses([recipe(POTION_OF_RECKLESSNESS, [scenario(1, 1, BAR, 50_000), scenario(1, 2, FINE_BAR, 90_000)])], null);
  expect(use).toMatchObject({ outputItemId: FINE_BAR, netProfit: 170_450, gain: 76_000 }); // Rank 1 already earned 94,450.
});
