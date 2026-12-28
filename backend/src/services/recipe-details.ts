import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { game } from "../config/game";

/** Bundled by `update-recipe-details` from the game client. */
export interface RetailRecipeDetails {
  build: string;
  /** Cost factor by how many percent of the recipe's difficulty the crafter's skill covers. */
  curves: Record<string, [percent: number, factor: number][]>;
  recipes: Record<string, [difficulty: number, amount: number, curveId: number]>;
}

export interface ForeverRecipeDetails {
  build: string;
  recipes: Record<string, [yellowAt: number, greyAt: number, cooldownHours: number, taughtBy: number, learnedAt: number]>;
  noDisenchant: number[];
}

const forever = game.id === "forever";
const read = <T>(name: string): T => JSON.parse(gunzipSync(readFileSync(new URL(`../data/${name}`, import.meta.url))).toString());
const retailDetails = forever ? null : read<RetailRecipeDetails>("recipe-details.json.gz");
const foreverDetails = forever ? read<ForeverRecipeDetails>("forever-recipe-details.json.gz") : null;
const kept = new Set(foreverDetails?.noDisenchant);

export interface Concentration {
  /** Skill at which the craft reaches the second rank by itself. */
  difficulty: number;
  /** Concentration by share of that skill, as straight lines between points. Before anything Ingenuity gives back. */
  costs: { skill: number; points: number }[];
}

/** What concentration costs on a recipe with two ranks. */
export function concentrationOf(recipeId: number): Concentration | null {
  const row = retailDetails?.recipes[recipeId];
  if (!row) return null;
  const [difficulty, amount, curveId] = row;
  return { difficulty, costs: retailDetails!.curves[curveId]!.map(([percent, factor]) => ({ skill: percent / 100, points: Math.round(factor * amount * 10) / 10 })) };
}

export interface RecipeTraining {
  /** Skill from which points stop being certain, and from which there are none. */
  yellowAt: number;
  greyAt: number;
  /** Hours between two crafts, 0 without a wait. */
  cooldownHours: number;
  /** The pattern, plan or recipe that teaches it, and the skill needed to learn it. Null when a trainer or something else does. */
  taughtBy: { itemId: number; skill: number } | null;
}

export function trainingOf(recipeId: number): RecipeTraining | null {
  const row = foreverDetails?.recipes[recipeId];
  if (!row) return null;
  const [yellowAt, greyAt, cooldownHours, itemId, skill] = row;
  return { yellowAt, greyAt, cooldownHours, taughtBy: itemId ? { itemId, skill } : null };
}

export const canDisenchant = (itemId: number) => !kept.has(itemId);
