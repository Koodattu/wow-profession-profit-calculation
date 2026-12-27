import { useSearchParams } from "next/navigation";
import type { FlipFilterQuery } from "@/lib/api";

const GOLD = 10_000;
export const FILTER_KEYS = ["category", "subcategory", "slot", "rarity"] as const;
export const NO_FILTERS = { category: null, subcategory: null, slot: null, rarity: null, budget: null };

/** The chosen kinds of item and the highest price to pay, as the address bar has them. */
export function useFlipFilters(defaultBudget = "any"): { filters: FlipFilterQuery; budget: string; key: string } {
  const params = useSearchParams();
  const requested = params.get("budget") ?? defaultBudget;
  const budget = requested === "any" || /^[1-9]\d{0,8}$/.test(requested) ? requested : defaultBudget;
  const filters: FlipFilterQuery = Object.fromEntries(FILTER_KEYS.flatMap((key) => params.get(key) ? [[key, params.get(key)!]] : []));
  if (budget !== "any") filters.budget = String(Number(budget) * GOLD);
  return { filters, budget, key: new URLSearchParams(filters as Record<string, string>).toString() };
}
