"use client";

import { useState, type FormEvent } from "react";
import Segmented from "@/components/Segmented";
import { useItemFilterOptions } from "@/features/item-browser";
import { FOREVER } from "@/lib/game";
import { copperToGold, EXPANSION_OPTIONS, FILTER_KEYS, goldToCopper, RARITY_OPTIONS } from "@/lib/market-filters";

type Change = (values: Record<string, string | null>) => void;
type MarketType = "all" | "commodity" | "realm";
const labels: Record<string, string> = {
  expansion: "Expansion",
  search: "Search", searchMode: "Match", type: "Market", category: "Category", subcategory: "Subcategory", slot: "Slot",
  rarity: "Rarity", rank: "Rank", usage: "Crafting use", profession: "Profession", availability: "Stock",
  minPrice: "Min price", maxPrice: "Max price", minQuantity: "Min listed", maxQuantity: "Max listed", traded: "Trade",
};
const valueLabels: Record<string, string> = {
  commodity: "Commodities", realm: FOREVER ? "Gear and other" : "Realm items", exact: "Exact name", reagent: "Reagents", crafted: "Crafted items",
  listed: "In stock", unlisted: "Not listed", none: "Unranked", unknown: "Unknown", true: "Daily",
};
const displayValue = (value: string) => Object.hasOwn(valueLabels, value) ? valueLabels[value] : value;

export default function MarketFilters({ params, search, onSearch, onChange, onClear }: {
  params: URLSearchParams;
  search: string;
  onSearch(value: string): void;
  onChange: Change;
  onClear: () => void;
}) {
  const options = useItemFilterOptions();
  const [open, setOpen] = useState(false);
  const category = params.get("category") ?? "";
  const categories = options.data?.categories ?? [];
  const subcategories = categories.find(option => option.name === category)?.subcategories ?? [];
  const type = params.get("type");
  const active = FILTER_KEYS.filter(key => key !== "sort" && params.get(key) && !["all", "contains"].includes(params.get(key)!));

  function choice(label: string, key: string, choices: ReadonlyArray<readonly [string, string]>, empty = "Any", disabled = false) {
    const value = params.get(key) ?? "";
    return <label className="flex min-w-0 flex-col gap-0.5 text-xs text-muted">
      {label}
      <select className="control px-2 text-foreground" value={value} disabled={disabled} onChange={event => onChange({ [key]: event.target.value || null, ...(key === "category" ? { subcategory: null } : {}) })}>
        <option value="">{empty}</option>
        {value && !choices.some(([id]) => id === value) && <option value={value}>{displayValue(value)}</option>}
        {choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>;
  }

  function describe(key: string) {
    const value = params.get(key)!;
    if (key === "minPrice" || key === "maxPrice") return `${copperToGold(value)}g`;
    if (key === "rarity") return RARITY_OPTIONS.find(([id]) => id === value)?.[1] ?? value;
    if (key === "expansion") return EXPANSION_OPTIONS.find(([id]) => id === value)?.[1] ?? value;
    if (key === "profession") return options.data?.professions?.find(option => String(option.id) === value)?.name ?? value;
    return ["type", "searchMode", "usage", "availability", "rank", "traded"].includes(key) ? displayValue(value) : value;
  }

  return <section className="panel scroll-area shrink-0 lg:max-h-full lg:w-60 lg:flex-none lg:self-start" aria-label="Market filters">
    <div className="panel-head sticky top-0 z-1">
      <h2 className="mr-auto">Filters</h2>
      {active.length > 0 && <button type="button" onClick={onClear} className="min-h-7 text-xs text-accent hover:underline pointer-coarse:min-h-11">Clear filters</button>}
      <button type="button" className="button lg:hidden" aria-expanded={open} aria-controls="market-filters" onClick={() => setOpen(value => !value)}>{open ? "Hide" : "Show"}</button>
    </div>
    {active.length > 0 && <div className="flex flex-wrap gap-1 px-2.5 pt-2" role="group" aria-label="Active filters">
      {active.map(key => <button type="button" key={key} aria-label={`Remove ${labels[key]}: ${describe(key)}`}
        onClick={() => onChange({ [key]: null, ...(key === "category" ? { subcategory: null } : {}) })}
        className="flex min-h-6 max-w-full items-center gap-1.5 rounded border border-accent/50 bg-accent/10 px-1.5 text-xs hover:bg-accent/20 pointer-coarse:min-h-11">
        <span className="truncate">{describe(key)}</span>
        <svg width="9" height="9" viewBox="0 0 12 12" aria-hidden="true" className="flex-none"><path d="m2 2 8 8m0-8-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
      </button>)}
    </div>}
    <div id="market-filters" className={`grid-cols-2 gap-x-3 gap-y-2 p-2.5 sm:grid-cols-3 lg:grid lg:grid-cols-1 ${open ? "grid" : "hidden"}`}>
      <input type="search" maxLength={100} aria-label="Search items" placeholder="Name or item ID" value={search} onChange={(event) => onSearch(event.target.value)} className="control col-span-full" />
      <div className="col-span-full"><Segmented<MarketType> label="Market type" options={[["all", "All"], ["commodity", "Commodities"], ["realm", FOREVER ? "Other" : "Realm"]]}
        value={type === "commodity" || type === "realm" ? type : "all"} onChange={(next) => onChange({ type: next === "all" ? null : next })} /></div>
      {options.failed && <p className="col-span-full text-xs text-muted" role="alert">Some choices did not load. Other filters still work. <button type="button" className="text-accent underline pointer-coarse:min-h-11" onClick={options.retry}>Retry filter options</button></p>}
      {!FOREVER && choice("Expansion", "expansion", EXPANSION_OPTIONS, "All")}
      {choice("Category", "category", [...categories.map(option => [option.name, option.name] as const), ["unknown", "Uncategorized"]], "All")}
      {category && category !== "unknown" && choice("Subcategory", "subcategory", subcategories.map(value => [value, value]), "All")}
      {choice("Profession", "profession", (options.data?.professions ?? []).map(option => [String(option.id), FOREVER || option.name.startsWith(`${option.expansion} `) ? option.name : `${option.expansion} ${option.name}`]))}
      {choice("Crafting use", "usage", [["reagent", "Reagents"], ["crafted", "Crafted items"]])}
      {!FOREVER && choice("Crafting rank", "rank", [["1", "Rank 1"], ["2", "Rank 2"], ["3", "Rank 3"], ["4", "Rank 4"], ["5", "Rank 5"], ["none", "Unranked"]])}
      {choice("Rarity", "rarity", RARITY_OPTIONS)}
      {choice("Equipment slot", "slot", (options.data?.slots ?? []).map(value => [value, value]))}
      {choice("Availability", "availability", [["listed", "In stock"], ["unlisted", "Not listed"]])}
      <RangeFilters key={["minPrice", "maxPrice", "minQuantity", "maxQuantity"].map(key => params.get(key)).join(":")} params={params} onChange={onChange} />
      <Check label="Traded daily" checked={params.get("traded") === "true"} onChange={(checked) => onChange({ traded: checked ? "true" : null })} />
      <Check label="Exact name" checked={params.get("searchMode") === "exact"} onChange={(checked) => onChange({ searchMode: checked ? "exact" : null })} />
    </div>
  </section>;
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return <label className="flex min-h-7 items-center gap-2 text-[13px] pointer-coarse:min-h-11">
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} className="size-4 accent-accent" />{label}
  </label>;
}

function RangeFilters({ params, onChange }: { params: URLSearchParams; onChange: Change }) {
  const [minPrice, setMinPrice] = useState(copperToGold(params.get("minPrice")));
  const [maxPrice, setMaxPrice] = useState(copperToGold(params.get("maxPrice")));
  const [minQuantity, setMinQuantity] = useState(params.get("minQuantity") ?? "");
  const [maxQuantity, setMaxQuantity] = useState(params.get("maxQuantity") ?? "");
  const [error, setError] = useState("");
  function apply(event: FormEvent) {
    event.preventDefault();
    try {
      const min = goldToCopper(minPrice);
      const max = goldToCopper(maxPrice);
      if (min !== null && max !== null && Number(min) > Number(max)) throw new Error("Minimum price must not exceed maximum price.");
      for (const quantity of [minQuantity, maxQuantity]) {
        if (quantity && (!/^\d+$/.test(quantity) || !Number.isSafeInteger(Number(quantity)))) throw new Error("Quantities must be non-negative whole numbers.");
      }
      if (minQuantity && maxQuantity && Number(minQuantity) > Number(maxQuantity)) throw new Error("Minimum quantity must not exceed maximum quantity.");
      setError("");
      onChange({ minPrice: min, maxPrice: max, minQuantity: minQuantity || null, maxQuantity: maxQuantity || null });
    } catch (cause) { setError((cause as Error).message); }
  }
  const field = (label: string, placeholder: string, value: string, setValue: (value: string) => void, inputMode: "decimal" | "numeric") =>
    <input aria-label={label} placeholder={placeholder} value={value} onChange={event => setValue(event.target.value)} inputMode={inputMode} maxLength={24}
      aria-describedby={error ? "market-range-error" : undefined} className="control w-full px-2" />;
  return <form onSubmit={apply} className="col-span-full grid gap-2" aria-label="Price and quantity ranges">
    <fieldset className="grid grid-cols-2 gap-1.5"><legend className="mb-0.5 text-xs text-muted">Price in gold</legend>
      {field("Minimum price (gold)", "From", minPrice, setMinPrice, "decimal")}{field("Maximum price (gold)", "To", maxPrice, setMaxPrice, "decimal")}
    </fieldset>
    <fieldset className="grid grid-cols-2 gap-1.5"><legend className="mb-0.5 text-xs text-muted">Units listed</legend>
      {field("Minimum quantity", "From", minQuantity, setMinQuantity, "numeric")}{field("Maximum quantity", "To", maxQuantity, setMaxQuantity, "numeric")}
    </fieldset>
    <button type="submit" className="button">Apply ranges</button>
    {error && <p id="market-range-error" role="alert" className="text-xs text-negative">{error}</p>}
  </form>;
}
