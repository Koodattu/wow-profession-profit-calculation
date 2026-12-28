import { useEffect, useState } from "react";
import { fetchCraftCosts, fetchDepths, fetchRecipeCosts, netProfit, type Depth, type RankScenario, type RecipeProfitResult, type ReagentCost } from "@/lib/api";
import { type CraftPlanEntry } from "@/lib/craft-plan";
import { buyOrder } from "@/lib/depth";
import { marketRegion } from "@/lib/game";
import { projectRecipeDetail } from "@/lib/recipe-scenario-projection";
import { selectedRealm, useSelectedRealm } from "@/lib/selected-realm";
import { useApi } from "@/lib/use-api";

export function usePlanPrices(entries: CraftPlanEntry[]) {
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const ids = [...new Set(entries.map((entry) => entry.recipeId))].sort((a, b) => a - b).join(",");
  const key = realmId === null || !ids ? null : `${realmId}/${ids}`;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; attempt: number; recipes: RecipeProfitResult[]; loadedAt: Date } | null>(null);
  const [failure, setFailure] = useState<{ key: string; attempt: number } | null>(null);

  useEffect(() => {
    if (key === null || realmId === null) return;
    let active = true;
    void fetchRecipeCosts(ids.split(",").map(Number), realmId).then((recipes) => {
      if (active) {
        setResult({ key, attempt, recipes, loadedAt: new Date() });
        setFailure(null);
      }
    }).catch(() => { if (active) setFailure({ key, attempt }); });
    return () => { active = false; };
  }, [ids, realmId, key, attempt]);

  const failed = realm.status === "error" || (key !== null && failure?.key === key && failure.attempt === attempt);
  const current = result?.key === key ? result : null;
  const materialIds = [...new Set(current?.recipes.flatMap((recipe) => recipe.scenarios.flatMap(({ cost }) => cost.reagents.map(({ itemId }) => itemId))))].sort((a, b) => a - b).slice(0, 200);
  const materialKey = !current || !materialIds.length ? null : `${marketRegion()}/${materialIds}/${current.attempt}`;
  // Without these the plan falls back to the lowest prices and offers no crafts.
  const depths = useApi(materialKey, () => fetchDepths(materialIds));
  const crafts = useApi(materialKey === null ? null : `${realmId}/${materialKey}`, () => fetchCraftCosts(materialIds, realmId!));
  return {
    realm, recipes: current?.recipes ?? null, loadedAt: current?.loadedAt,
    depths: depths.data?.items ?? {}, craftCosts: crafts.data ?? {},
    failed, loading: realm.status === "loading" || (key !== null && !failed && current?.attempt !== attempt),
    refresh() {
      if (realm.status === "error") void selectedRealm.retry();
      else setAttempt((value) => value + 1);
    },
  };
}

/** Bulk prices and stock the visitor already has, by item. */
interface PlanContext { depths?: Record<string, Depth>; owned?: Record<string, number> }

export interface PlanMaterial extends ReagentCost {
  /** Units that other recipes in the plan make. */
  made: number;
  /** Units still to buy. */
  buy: number;
  /** What those units cost at current listings, null when too few are listed. */
  buyPrice: number | null;
}

/** Buys the cheapest listings first where they are known, and at the lowest price otherwise. */
function orderPrice({ itemId, unitPrice, vendorPrice }: ReagentCost, units: number, depths: Record<string, Depth>): number | null {
  if (units === 0) return 0;
  const depth = depths[itemId];
  if (!depth) return unitPrice === null ? null : unitPrice * units;
  const order = buyOrder(depth, units, vendorPrice ?? null);
  return order.units < units ? null : order.total;
}

export function valueCraftPlan(entries: CraftPlanEntry[], recipes: RecipeProfitResult[], { depths = {}, owned = {} }: PlanContext = {}) {
  const byId = new Map(recipes.map((recipe) => [recipe.recipeId, recipe]));
  const choices = entries.map((entry) => {
    const recipe = byId.get(entry.recipeId);
    return { entry, recipe, choice: recipe && projectRecipeDetail(recipe).find((scenario) => scenario.scenarioKey === entry.scenarioKey) };
  });
  const materials = new Map<number, PlanMaterial>();
  const produced = new Map<number, { units: number; crafts: { scenario: RankScenario; crafts: number }[] }>();
  for (const { entry, choice } of choices) {
    if (!choice) continue;
    const { scenario } = choice;
    for (const reagent of scenario.cost.reagents) {
      const previous = materials.get(reagent.itemId);
      const quantity = (previous?.quantity ?? 0) + reagent.quantity * entry.crafts;
      materials.set(reagent.itemId, { ...reagent, quantity, unitPrice: previous?.unitPrice === null ? null : reagent.unitPrice, totalPrice: null, made: 0, buy: quantity, buyPrice: null });
    }
    if (scenario.outputItemId !== null) {
      const product = produced.get(scenario.outputItemId) ?? { units: 0, crafts: [] };
      product.units += scenario.outputQuantity * entry.crafts;
      product.crafts.push({ scenario, crafts: entry.crafts });
      produced.set(scenario.outputItemId, product);
    }
  }
  for (const material of materials.values()) {
    material.made = Math.min(material.quantity, produced.get(material.itemId)?.units ?? 0);
    const needed = material.quantity - material.made;
    material.totalPrice = orderPrice(material, needed, depths);
    material.buy = Math.max(0, needed - (owned[material.itemId] ?? 0));
    material.buyPrice = orderPrice(material, material.buy, depths);
  }

  // What one unit costs on average, whether it is bought or made in this plan.
  const averages = new Map<number, number | null>();
  function average(itemId: number): number | null {
    const known = averages.get(itemId);
    if (known !== undefined) return known;
    const material = materials.get(itemId)!;
    // Two recipes can make each other's materials. The lowest price ends that loop.
    averages.set(itemId, material.unitPrice);
    const product = produced.get(itemId);
    const making = material.made && product ? sum(product.crafts.map(({ scenario, crafts }) => craftCost(scenario, crafts))) : 0;
    const value = making === null || material.totalPrice === null ? null : (material.totalPrice + (product ? making * material.made / product.units : 0)) / material.quantity;
    averages.set(itemId, value);
    return value;
  }
  function craftCost({ cost }: RankScenario, crafts: number): number | null {
    return cost.reagentsComplete === false ? null : sum(cost.reagents.map(({ itemId, quantity }) => {
      const price = average(itemId);
      return price === null ? null : price * quantity * crafts;
    }));
  }

  const rows = choices.map(({ entry, recipe, choice }) => {
    const scenario = choice?.scenario;
    const itemId = scenario?.outputItemId ?? null;
    const units = (scenario?.outputQuantity ?? 0) * entry.crafts;
    const all = itemId === null ? 0 : produced.get(itemId)!.units;
    // Units that other recipes in the plan take are neither sold nor counted as a cost here.
    const soldShare = itemId === null || !all ? 1 : 1 - (materials.get(itemId)?.made ?? 0) / all;
    const making = scenario ? craftCost(scenario, entry.crafts) : null;
    const cost = making === null ? null : Math.round(making * soldShare);
    const output = scenario?.outputTotalPrice == null ? soldShare === 0 ? 0 : null : Math.round(scenario.outputTotalPrice * entry.crafts * soldShare);
    const sold = Math.round(units * soldShare);
    return { entry, recipe, choice, cost, output, units, sold, profit: netProfit(output, cost) };
  });
  const cost = rows.some((row) => row.cost === null) ? null : sum([...materials.values()].map((material) => material.totalPrice));
  const output = sum(rows.map((row) => row.output));
  return {
    rows, materials: [...materials.values()].sort((a, b) => a.itemName.localeCompare(b.itemName) || a.itemId - b.itemId),
    cost, output, profit: netProfit(output, cost), toBuy: sum([...materials.values()].map((material) => material.buyPrice)),
    incompleteChoices: rows.filter(({ choice }) => choice?.scenario.cost.reagentsComplete !== true).length,
  };
}

/** Null as soon as one part is unknown. */
function sum(values: readonly (number | null)[]): number | null {
  return values.reduce<number | null>((total, value) => (total === null || value === null ? null : total + value), 0);
}
