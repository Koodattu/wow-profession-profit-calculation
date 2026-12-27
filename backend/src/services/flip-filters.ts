import { inArray } from "drizzle-orm";
import { db } from "../db";
import { items } from "../db/schema";
import { isDatabaseId } from "../routes/validation";
import { catalogItem } from "./item-catalog";

const UNKNOWN = "unknown";
const NOT_WORN = new Set(["Non-equippable", "NON_EQUIP"]);

export interface FlipFilters {
  category?: string;
  subcategory?: string;
  slot?: string;
  rarity?: string;
  /** Highest price to pay, in copper. */
  budget?: number;
}

export interface FilterChoice { value: string; count: number }

/** What the flips at hand can be narrowed down to. */
export interface FlipChoices {
  categories: FilterChoice[];
  subcategories: FilterChoice[];
  slots: FilterChoice[];
  rarities: FilterChoice[];
}

export function parseFlipFilters(query: Record<string, string>): FlipFilters {
  const filters: FlipFilters = {};
  for (const key of ["category", "subcategory", "slot", "rarity"] as const) {
    const value = query[key];
    if (!value) continue;
    if (value.length > 100) throw new Error(`Invalid ${key}`);
    filters[key] = value;
  }
  if (query.budget) {
    const budget = Number(query.budget);
    if (!Number.isSafeInteger(budget) || budget <= 0) throw new Error("Invalid budget");
    filters.budget = budget;
  }
  return filters;
}

type Traits = Record<"category" | "subcategory" | "slot" | "rarity", string>;

async function readTraits(ids: number[]): Promise<Map<number, Traits>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ id: items.id, category: items.itemClass, subcategory: items.itemSubclass, slot: items.inventoryType, rarity: items.itemQuality })
    .from(items).where(inArray(items.id, ids.filter(isDatabaseId)));
  return new Map(rows.map(({ id, category, subcategory, slot, rarity }) => [id, {
    category: category ?? UNKNOWN, subcategory: subcategory ?? UNKNOWN, slot: slot && !NOT_WORN.has(slot) ? slot : "",
    rarity: String(rarity ?? catalogItem(id)?.quality ?? UNKNOWN),
  }]));
}

const KEYS = ["category", "subcategory", "slot", "rarity"] as const;

/**
 * Narrows flips by kind of item before a list is cut to its best rows. Each
 * choice counts what is left by the other filters, so none leads to an empty list.
 */
export async function filterFlips<T extends { itemId: number; buyPrice?: number }>(rows: T[], filters: FlipFilters): Promise<{ rows: T[]; choices: FlipChoices }> {
  const affordable = filters.budget === undefined ? rows : rows.filter((row) => (row.buyPrice ?? 0) <= filters.budget!);
  const traits = await readTraits([...new Set(affordable.map((row) => row.itemId))]);
  const matches = (row: T, except?: (typeof KEYS)[number]) => KEYS.every((key) => key === except
    // A subcategory belongs to its category and goes when that changes.
    || (except === "category" && key === "subcategory") || !filters[key] || traits.get(row.itemId)?.[key] === filters[key]);
  const choices = (key: (typeof KEYS)[number]): FilterChoice[] => {
    const counts = new Map<string, number>();
    for (const row of affordable) {
      const value = traits.get(row.itemId)?.[key];
      if (value && matches(row, key)) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value));
  };
  return {
    rows: affordable.filter((row) => matches(row)),
    choices: { categories: choices("category"), subcategories: filters.category ? choices("subcategory") : [], slots: choices("slot"), rarities: choices("rarity") },
  };
}
