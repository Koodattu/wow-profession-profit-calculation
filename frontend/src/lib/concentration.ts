import type { Concentration } from "./api";
import { cleanCounts, createSaved } from "./saved";

/** Skill the visitor entered, by recipe. */
export const craftingSkill = createSaved("crafting-skill-v1", cleanCounts(9_999));

/** Share of the asked skill to go by until the visitor enters their own. From here up the cost hardly changes. */
export const USUAL_SKILL = 0.8;

/** Concentration one craft takes, before anything Ingenuity gives back. */
export function concentrationCost({ difficulty, costs }: Concentration, skill: number): number {
  const share = Math.min(1, Math.max(0, skill / difficulty));
  const after = costs.findIndex((point) => point.skill >= share);
  if (after <= 0) return Math.round(costs[0]?.points ?? 0);
  const [from, to] = [costs[after - 1], costs[after]];
  return Math.round(from.points + (to.points - from.points) * (share - from.skill) / (to.skill - from.skill));
}
