"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import WowheadLink from "@/app/WowheadLink";
import Change from "@/components/Change";
import { SkillRange } from "@/components/Crafting";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import { RankedText } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Materials from "@/components/Materials";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import Segmented from "@/components/Segmented";
import { sortRows, type SortState } from "@/components/SortHeader";
import Sparkline, { hasShape } from "@/components/Sparkline";
import { useProfessionValuation } from "@/features/profession-valuation";
import { netProfit, type ProfessionDetail, type ProfessionRecipeCost, type RankScenario } from "@/lib/api";
import { BASE_PATH, FOREVER, recipeWowhead } from "@/lib/game";
import { professionIcon } from "@/lib/game-icons";
import { getItemQualityClass } from "@/lib/item-quality";
import { hasRankedOutput, NORMAL_SCENARIOS, projectRecipeSummary } from "@/lib/recipe-scenario-projection";
import { SOLD_TIP, soldText } from "@/lib/sales";

const METRICS = [["cost", "Cost"], ["output", "Sells for"], ["profit", "Profit"], ["margin", "Margin"]] as const;
type Metric = (typeof METRICS)[number][0];
const SCENARIO_TIPS: Record<string, string> = FOREVER ? {
  "rank:1:1": "Materials are the cheapest listings, or a vendor's price where that is lower.",
} : {
  "rank:1:1": "Rank 1 materials, rank 1 result.",
  "rank:2:2": "Rank 2 materials, rank 2 result.",
  "rank:1:2": "Rank 1 materials raised to a rank 2 result with concentration.",
};
/** One way to craft leaves room to show what it takes. */
const WITH_MATERIALS = NORMAL_SCENARIOS.length === 1;

type Market = NonNullable<RankScenario["outputMarket"]>;
/** What is known about demand. A column that no recipe has a value for is left out. */
const DEMAND: ReadonlyArray<{ key: string; label: ReactNode; has(market: Market): boolean; show(market: Market, quantity: number): ReactNode }> = [
  { key: "usual", label: <Hint title="Usual" tip="Median daily price of the last 14 days for what one craft makes.">Usual</Hint>, has: (market) => market.typical !== null, show: (market, quantity) => <Money value={market.typical! * quantity} /> },
  { key: "week", label: "Week", has: (market) => market.change7d !== null, show: (market) => <Change value={market.change7d} /> },
  { key: "sold", label: <Hint title="Sold a day" tip={SOLD_TIP}>Sold a day</Hint>, has: (market) => market.movedPerDay !== null, show: (market) => soldText(market.movedPerDay!) },
  { key: "trend", label: "30 days", has: (market) => hasShape(market.spark), show: (market) => <Sparkline values={market.spark} /> },
];

/** Icon, demand and trend come from the best rank the recipe makes. */
const byRank = (recipe: ProfessionRecipeCost) => [...recipe.scenarios].sort((a, b) => b.outputRank - a.outputRank);
const marketOf = (recipe: ProfessionRecipeCost) => byRank(recipe).find((scenario) => scenario.outputMarket)?.outputMarket;

function metric(scenario: RankScenario | null | undefined, key: Metric): number | null {
  if (!scenario) return null;
  if (key === "cost") return scenario.cost.totalCost;
  if (key === "output") return scenario.outputTotalPrice;
  const profit = netProfit(scenario.outputTotalPrice, scenario.cost.totalCost);
  return key === "profit" ? profit : profit === null || !scenario.cost.totalCost ? null : profit / scenario.cost.totalCost;
}

/** Highest profit of any scenario: what the recipe can do at its best. */
function bestProfit(recipe: ProfessionRecipeCost): number | null {
  const profits = recipe.scenarios.flatMap((scenario) => metric(scenario, "profit") ?? []);
  return profits.length ? Math.max(...profits) : null;
}

export default function ProfessionClient({ profession }: { profession: ProfessionDetail }) {
  const valuation = useProfessionValuation(profession.id);
  const params = useSearchParams();
  const query = (params.get("q") ?? "").slice(0, 160);
  const scenarioKey = NORMAL_SCENARIOS.find((entry) => entry.scenarioKey === params.get("scenario"))?.scenarioKey ?? "rank:1:1";
  const requested = params.get("sort") ?? "";
  const sortKey = ["category", "name", "skill", ...METRICS.map(([key]) => key as string)].includes(requested) ? requested : "best";
  const direction = params.get("dir") === "asc" ? "asc" : params.get("dir") === "desc" ? "desc" : sortKey === "name" || sortKey === "cost" || sortKey === "skill" ? "asc" : "desc";
  const positiveOnly = params.get("positive") === "1";
  const byCategory = sortKey === "category";
  const returnTo = `/professions/${profession.id}${params.size ? `?${params.toString()}` : ""}`;
  const recipeHref = (id: number) => `/recipes/${id}?from=${encodeURIComponent(returnTo)}`;
  function change(values: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value); else next.delete(key);
    }
    window.history.replaceState(null, "", `${BASE_PATH}/professions/${profession.id}${next.size ? `?${next}` : ""}`);
  }

  const categories = new Map(profession.categories.map((category) => [category.id, category.name]));
  const categoryOf = (recipe: ProfessionRecipeCost) => categories.get(recipe.categoryId ?? 0) ?? "Other";
  const matching = (valuation.data ?? []).filter((recipe) => `${recipe.recipeName} ${categoryOf(recipe)}`.toLowerCase().includes(query.trim().toLowerCase())
    && (!positiveOnly || (bestProfit(recipe) ?? 0) > 0));
  const byName = [...matching].sort((a, b) => a.recipeName.localeCompare(b.recipeName) || a.recipeId - b.recipeId);
  const order: SortState = byCategory ? { key: sortKey, direction: "asc" } : { key: sortKey, direction };
  const rows = sortRows(byName, order, (recipe, key) => key === "category" ? categoryOf(recipe) : key === "name" ? recipe.recipeName : key === "skill" ? recipe.training?.greyAt
    : key === "best" ? bestProfit(recipe) : metric(recipe.scenarios.find((entry) => entry.scenarioKey === scenarioKey), key as Metric));

  const markets = (valuation.data ?? []).flatMap((recipe) => marketOf(recipe) ?? []);
  const demand = DEMAND.filter(({ has }) => markets.some(has));
  const withSkill = (valuation.data ?? []).some((recipe) => recipe.training);
  const columnCount = 1 + Number(withSkill) + Number(WITH_MATERIALS) + NORMAL_SCENARIOS.length * METRICS.length + demand.length;

  function sortButton(label: string, key: string, scenario?: string) {
    const active = sortKey === key && (scenario === undefined || scenario === scenarioKey);
    const first = key === "name" || key === "cost" || key === "skill" ? "asc" : "desc";
    const next = active ? direction === "asc" ? "desc" : "asc" : first;
    return { active, node: <button type="button" className="sort-button" onClick={() => change({ sort: key, scenario: scenario ?? null, dir: next === first ? null : next })}>{label}
      <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" className={active ? "" : "opacity-0"}><path d={active && direction === "asc" ? "M4 1 7.5 7h-7z" : "M4 7 .5 1h7z"} fill="currentColor" /></svg></button> };
  }
  const sorted = (active: boolean) => active ? direction === "asc" ? "ascending" as const : "descending" as const : undefined;
  const nameSort = sortButton("Recipe", "name");
  const skillSort = sortButton("Skill", "skill");

  return <section className="panel fill-column">
    <div className="panel-head">
      <h1 className="font-title mr-2 flex items-center gap-2 text-lg leading-none"><ItemIcon icon={professionIcon(profession.name)} />{profession.name}</h1>
      <input type="text" aria-label="Search recipes" value={query} maxLength={160} onChange={(event) => change({ q: event.target.value })} placeholder="Recipe or category" className="control w-56" />
      <Segmented label="Order" options={[["best", "Best profit first"], ["category", "By category"]]} value={sortKey} onChange={(next) => change({ sort: next === "best" ? null : next, scenario: null, dir: null })} />
      <label className="flex min-h-8 items-center gap-2 text-[13px] pointer-coarse:min-h-11"><input type="checkbox" checked={positiveOnly} onChange={(event) => change({ positive: event.target.checked ? "1" : null })} className="size-4 accent-accent" />Only profitable</label>
      {valuation.data && <p role="status" className="ml-auto text-xs text-muted">{rows.length === valuation.data.length ? `${rows.length} recipes` : `${rows.length} of ${valuation.data.length} recipes`}</p>}
    </div>
    {valuation.status === "refresh-error" && <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-1.5 text-negative">
      Prices did not refresh. These are the last ones loaded. <button type="button" className="button" onClick={valuation.retry}>Retry prices</button>
    </div>}
    {valuation.status === "selection-required" ? <Notice>Pick your realm at the top to value recipes.</Notice>
      : valuation.status === "loading" ? <Notice>Loading recipe prices…</Notice>
      : valuation.status === "error" ? <Notice alert><p>Recipe prices did not load.</p><button type="button" className="button mt-3" onClick={valuation.retry}>Retry prices</button></Notice>
      : rows.length === 0 ? <Notice><p>No recipes match these filters.</p><button type="button" className="button mt-3" onClick={() => window.history.replaceState(null, "", `${BASE_PATH}/professions/${profession.id}`)}>Reset filters</button></Notice>
      : <div className="scroll-area" role="region" aria-label={`${profession.name} recipe prices`} tabIndex={0}>
        <div className={`row-clip ${WITH_MATERIALS ? "min-w-[520px] sm:min-w-[1000px]" : "min-w-[1400px]"}`}><table className={`grid-table [&_thead_th]:sticky [&_thead_th]:z-2 ${WITH_MATERIALS ? "[&_.num]:px-4" : "[&_td]:px-2 [&_thead_th]:px-2"}`}>
          <thead>
            <tr>
              <th scope="col" rowSpan={2} aria-sort={sorted(nameSort.active)} className="top-0 left-0 z-3! w-72 align-bottom max-sm:w-44">{nameSort.node}</th>
              {withSkill && <th scope="col" rowSpan={2} aria-sort={sorted(skillSort.active)} className="top-0 border-l border-border align-bottom max-sm:hidden">{skillSort.node}</th>}
              {WITH_MATERIALS && <th scope="col" rowSpan={2} className="top-0 border-l border-border align-bottom leading-[30px] max-sm:hidden">Materials</th>}
              {NORMAL_SCENARIOS.map((entry) => <th key={entry.scenarioKey} scope="colgroup" colSpan={METRICS.length} className="top-0 border-l border-border text-center text-foreground"><Hint tip={SCENARIO_TIPS[entry.scenarioKey]}><RankedText>{entry.label}</RankedText></Hint></th>)}
              {demand.length > 0 && <th scope="colgroup" colSpan={demand.length} className="top-0 border-l border-border text-center text-foreground">Demand</th>}
            </tr>
            <tr>
              {NORMAL_SCENARIOS.map((entry) => METRICS.map(([key, label], index) => {
                const { active, node } = sortButton(label, key, entry.scenarioKey);
                return <th key={`${entry.scenarioKey}:${key}`} scope="col" aria-sort={sorted(active)} className={`num top-[30px] ${index === 0 ? "border-l border-border" : ""}`}>{node}</th>;
              }))}
              {demand.map(({ key, label }, index) => <th key={key} scope="col" className={`top-[30px] ${key === "trend" ? "" : "num"} ${index === 0 ? "border-l border-border" : ""}`}>{label}</th>)}
            </tr>
          </thead>
          <tbody>{rows.map((recipe, index) => {
            const category = categoryOf(recipe);
            return <Fragment key={recipe.recipeId}>
              {byCategory && (index === 0 || categoryOf(rows[index - 1]) !== category) && <tr className="bg-raised"><th scope="rowgroup" colSpan={columnCount} className="text-accent">{category}</th></tr>}
              <RecipeRow recipe={recipe} href={recipeHref(recipe.recipeId)} fallbackIcon={professionIcon(profession.name)} demand={demand} columnCount={columnCount} withSkill={withSkill} />
            </Fragment>;
          })}</tbody>
        </table></div>
      </div>}
    <div className="flex flex-wrap gap-x-4 border-t border-border px-3 py-1 text-xs text-muted">
      <span>Prices are for one craft. Profit is after materials and the 5% auction cut{!FOREVER && ", without bonus crafts or saved materials"}.</span>
      <Link href="/craft-plan" className="ml-auto text-accent hover:underline">Craft plan</Link>
    </div>
  </section>;
}

function RecipeRow({ recipe, href, fallbackIcon, demand, columnCount, withSkill }: { recipe: ProfessionRecipeCost; href: string; fallbackIcon: string; demand: typeof DEMAND; columnCount: number; withSkill: boolean }) {
  const projection = projectRecipeSummary(recipe);
  const top = byRank(recipe);
  const market = marketOf(recipe);
  const product = top.find((scenario) => scenario.outputIcon) ?? top[0];
  const quantity = product?.outputQuantity ?? 1;
  const name = <th scope="row" className="sticky left-0 z-1 max-w-72 bg-card max-sm:max-w-44">
    <span className="flex items-center gap-2"><ItemIcon icon={product?.outputIcon} quality={product?.outputItemQuality} fallback={fallbackIcon} />
      <WowheadLink href={href} about={recipeWowhead(recipe.recipeId, product?.outputItemId)} className={`row-link min-w-0 ${getItemQualityClass(product?.outputItemQuality)}`}><ItemName>{recipe.recipeName}</ItemName></WowheadLink>
      {quantity > 1 && <span className="text-xs text-muted">×{quantity}</span>}</span>
  </th>;
  if (projection.kind === "salvage") return <tr>{name}<td colSpan={columnCount - 1} className="border-l border-border/60">
    <span className="flex flex-wrap gap-x-6 whitespace-normal py-1"><span className="text-muted">Profit by input</span>
      {projection.scenarios.map((entry) => <span key={entry.scenarioKey} className="whitespace-nowrap"><span className="text-muted">{entry.label}</span> <span><Money value={metric(entry.scenario, "profit")} signed /></span></span>)}
    </span></td></tr>;
  // Without ranks the item has one price, so the other columns would repeat it against dearer materials.
  const ranked = hasRankedOutput(recipe);
  const scenarios = ranked ? projection.scenarios : projection.scenarios.slice(0, 1);
  const profits = scenarios.map(({ scenario }) => metric(scenario, "profit"));
  const best = Math.max(...profits.map((profit) => profit ?? -Infinity));
  return <tr>
    {name}
    {withSkill && <td className="border-l border-border/60 max-sm:hidden">{recipe.training && recipe.training.greyAt > 0 && <SkillRange {...recipe.training} />}</td>}
    {WITH_MATERIALS && <td className="border-l border-border/60 max-sm:hidden min-[100rem]:w-full min-[100rem]:max-w-0"><Materials reagents={recipe.scenarios[0]?.cost.reagents ?? []} named /></td>}
    {scenarios.map(({ scenarioKey, scenario }, index) => {
      const margin = metric(scenario, "margin");
      const winner = profits[index] === best && best > 0 && profits.filter((profit) => profit !== null).length > 1;
      return <Fragment key={scenarioKey}>
        <Cell className="border-l border-border/60"><Money value={metric(scenario, "cost")} /></Cell>
        <Cell><Money value={metric(scenario, "output")} /></Cell>
        <Cell className={`font-medium ${winner ? "bg-positive/10" : ""}`}><Money value={profits[index]} signed /></Cell>
        <Cell className="text-muted">{margin === null ? "–" : `${Math.round(margin * 100).toLocaleString("en-GB").replace("-", "−")}%`}</Cell>
      </Fragment>;
    })}
    {scenarios.length < projection.scenarios.length && <td colSpan={(projection.scenarios.length - 1) * METRICS.length} className="border-l border-border/60 text-center text-xs text-muted">{recipe.qualityTierType === "none" ? "No ranks" : "One price for every quality"}</td>}
    {demand.map(({ key, has, show }, index) => <td key={key} className={`${key === "trend" ? "" : "num"} ${index === 0 ? "border-l border-border/60" : ""}`}>
      {market && has(market) ? show(market, quantity) : key !== "trend" && <span className="text-muted">–</span>}
    </td>)}
  </tr>;
}

function Cell({ className = "", children }: { className?: string; children: ReactNode }) {
  return <td className={`num ${className}`}>{children}</td>;
}
