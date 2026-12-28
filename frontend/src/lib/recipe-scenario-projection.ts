import { FOREVER } from "./game";
import type {
  ProfessionRecipeCost,
  RankScenario,
  RecipeHistoryPoint,
  RecipeProfitResult,
} from "./api";

/** Whether better materials or concentration make another item. Gear has quality too, but every quality is one item with one lowest price. */
export const hasRankedOutput = ({ scenarios }: Pick<ProfessionRecipeCost, "scenarios">) =>
  scenarios.every((scenario) => scenario.outputItemId === null) || new Set(scenarios.map((scenario) => scenario.outputItemId)).size > 1;

/** Forever has no crafting ranks. Its recipes use the key of rank 1. */
export const NORMAL_SCENARIOS = FOREVER ? [{ scenarioKey: "rank:1:1", label: "One craft" }] as const : [
  { scenarioKey: "rank:1:1", label: "R1 materials" },
  { scenarioKey: "rank:2:2", label: "R2 materials" },
  { scenarioKey: "rank:1:2", label: "R1 materials, concentration" },
] as const;

export interface ProjectedRecipeScenario {
  scenarioKey: string;
  label: string;
  scenario: RankScenario;
  history: RecipeHistoryPoint[];
}

export interface RecipeSummaryProjection {
  kind: "normal" | "salvage";
  scenarios: Array<{
    scenarioKey: string;
    label: string;
    scenario: RankScenario | null;
  }>;
}

function salvageLabel(scenario: RankScenario): string {
  const input = scenario.cost.reagents[0];
  return input ? `${input.itemName} ×${input.quantity} (${input.qualityRank ? `R${input.qualityRank}` : `item ${input.itemId}`})` : `Input ${scenario.inputItemId ?? "unknown"}`;
}

export function projectRecipeSummary(valuation: ProfessionRecipeCost): RecipeSummaryProjection {
  const byKey = new Map(valuation.scenarios.map((scenario) => [scenario.scenarioKey, scenario]));
  if (valuation.scenarios.some((scenario) => scenario.isSalvage)) {
    return {
      kind: "salvage",
      scenarios: valuation.scenarios.map((scenario) => ({
        scenarioKey: scenario.scenarioKey,
        label: salvageLabel(scenario),
        scenario,
      })),
    };
  }

  return {
    kind: "normal",
    scenarios: NORMAL_SCENARIOS.map(({ scenarioKey, label }) => ({
      scenarioKey,
      label,
      scenario: byKey.get(scenarioKey) ?? null,
    })),
  };
}

export function projectRecipeDetail(
  valuation: RecipeProfitResult,
  history: Readonly<Record<string, RecipeHistoryPoint[]>> = {},
): ProjectedRecipeScenario[] {
  return valuation.scenarios.map((scenario) => ({
    scenarioKey: scenario.scenarioKey,
    label: scenario.isSalvage
      ? salvageLabel(scenario)
      : NORMAL_SCENARIOS.find((candidate) => candidate.scenarioKey === scenario.scenarioKey)?.label ?? scenario.scenarioKey,
    scenario,
    history: history[scenario.scenarioKey] ?? [],
  }));
}
