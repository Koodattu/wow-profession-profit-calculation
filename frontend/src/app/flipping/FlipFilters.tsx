"use client";

import { Notice } from "@/components/Panel";
import type { FlipChoices, FilterChoice } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { RARITY_OPTIONS } from "@/lib/market-filters";
import { setQuery } from "@/lib/set-query";
import { FILTER_KEYS, NO_FILTERS, useFlipFilters } from "./flip-query";

const BUDGETS: ReadonlyArray<readonly [string, string]> = FOREVER
  ? [["1", "Up to 1g"], ["10", "Up to 10g"], ["100", "Up to 100g"], ["1000", "Up to 1k gold"], ["any", "Any price"]]
  : [["1000", "Up to 1k gold"], ["10000", "Up to 10k gold"], ["100000", "Up to 100k gold"], ["1000000", "Up to 1M gold"], ["any", "Any price"]];
const NONE: FlipChoices = { categories: [], subcategories: [], slots: [], rarities: [] };

const rarityName = (value: string) => RARITY_OPTIONS.find(([id]) => id === value)?.[1] ?? value;
const plainName = (value: string) => value === "unknown" ? "Unknown" : value;

function Choice({ label, empty, value, choices, name = plainName, onChange }: {
  label: string; empty: string; value: string; choices: FilterChoice[]; name?: (value: string) => string; onChange(value: string | null): void;
}) {
  // One kind of item leaves nothing to choose.
  if (!value && choices.length < 2) return null;
  return <select aria-label={label} className={`control px-2 ${value ? "border-accent/60" : ""}`} value={value} onChange={(event) => onChange(event.target.value || null)}>
    <option value="">{empty}</option>
    {value && !choices.some((choice) => choice.value === value) && <option value={value}>{name(value)}</option>}
    {choices.map((choice) => <option key={choice.value} value={choice.value}>{name(choice.value)} ({choice.count})</option>)}
  </select>;
}

/** Narrows a list of flips to a kind of item. Only offers what the list holds. */
export default function FlipFilters({ choices, defaultBudget, priced = true }: { choices: FlipChoices | null | undefined; defaultBudget?: string; priced?: boolean }) {
  const { filters, budget } = useFlipFilters(defaultBudget);
  const { categories, subcategories, slots, rarities } = choices ?? NONE;
  return <div role="group" aria-label="Filters" className="grid w-full grid-cols-2 items-center gap-1.5 sm:flex sm:w-auto sm:flex-wrap">
    <Choice label="Type" empty="All types" value={filters.category ?? ""} choices={categories} onChange={(category) => setQuery({ category, subcategory: null })} />
    {filters.category && <Choice label="Subtype" empty="All subtypes" value={filters.subcategory ?? ""} choices={subcategories} onChange={(subcategory) => setQuery({ subcategory })} />}
    <Choice label="Slot" empty="All slots" value={filters.slot ?? ""} choices={slots} onChange={(slot) => setQuery({ slot })} />
    <Choice label="Rarity" empty="Any rarity" value={filters.rarity ?? ""} choices={rarities} name={rarityName} onChange={(rarity) => setQuery({ rarity })} />
    {priced && <select aria-label="Buy price" className={`control px-2 ${budget !== (defaultBudget ?? "any") ? "border-accent/60" : ""}`} value={budget}
      onChange={(event) => setQuery({ budget: event.target.value === (defaultBudget ?? "any") ? null : event.target.value })}>
      {!BUDGETS.some(([value]) => value === budget) && <option value={budget}>{`Up to ${budget}g`}</option>}
      {BUDGETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>}
  </div>;
}

/** An empty list, with a way out when filters emptied it. */
export function NoFlips({ children, defaultBudget }: { children: string; defaultBudget?: string }) {
  const { filters, budget } = useFlipFilters(defaultBudget);
  const filtered = FILTER_KEYS.some((key) => filters[key]) || budget !== (defaultBudget ?? "any");
  if (!filtered) return <Notice>{children}</Notice>;
  return <Notice><p className="mb-3">Nothing matches these filters.</p>
    <button type="button" className="button" onClick={() => setQuery(NO_FILTERS)}>Clear filters</button></Notice>;
}
