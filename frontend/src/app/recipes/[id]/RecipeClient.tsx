"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { netProfit, type RankScenario, type RecipeHistoryPoint, type RecipeProfitResult } from "@/lib/api";
import { FOREVER, marketRegion, wowheadTooltip, wowheadUrl, type WowheadType } from "@/lib/game";
import { professionIcon } from "@/lib/game-icons";
import WowheadLink from "@/app/WowheadLink";
import Change from "@/components/Change";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import { Rank, RankedText } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import Sparkline, { hasShape } from "@/components/Sparkline";
import { formatPrice } from "@/lib/money";
import { getItemQualityClass } from "@/lib/item-quality";
import TimeRangeTabs from "@/app/TimeRangeTabs";
import HistoryLineChart from "@/app/HistoryLineChart";
import HistoryRecords from "@/app/HistoryRecords";
import HistoryLink from "@/app/HistoryLink";
import { isDailyHistoryRange, type HistoryRange } from "@/lib/time-ranges";
import { soldText } from "@/lib/sales";
import { useSelectedRealm } from "@/lib/selected-realm";
import { projectRecipeDetail } from "@/lib/recipe-scenario-projection";
import { craftPlan, useCraftPlan, validCraftCount, MAX_CRAFTS } from "@/lib/craft-plan";

interface Props {
  recipe: RecipeProfitResult;
  returnTo?: string;
  historyRange: HistoryRange;
  onHistoryRangeChange(range: HistoryRange): void;
  history: Record<string, RecipeHistoryPoint[]>;
  historyLoading: boolean;
  historyFailed: boolean;
  onRetryHistory(): void;
}

export default function RecipeClient({ recipe, returnTo, historyRange, onHistoryRangeChange, history, historyLoading, historyFailed, onRetryHistory }: Props) {
  const projectedScenarios = projectRecipeDetail(recipe, history);
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const plan = useCraftPlan();
  const [crafts, setCrafts] = useState("1");
  const [message, setMessage] = useState("");
  const [planError, setPlanError] = useState("");
  const count = Number(crafts);
  const valid = validCraftCount(count);
  const professionPath = `/professions/${recipe.professionId}`;
  const fromPlan = returnTo === "/craft-plan" || returnTo === "/craft-plan#plan-recipes";
  const backHref = returnTo && (fromPlan || returnTo.split("?")[0] === professionPath) ? returnTo : professionPath;
  const recipeQuery = new URLSearchParams({ range: historyRange, from: backHref });
  const itemQuery = new URLSearchParams();
  if (realmId !== null) {
    recipeQuery.set("realm", String(realmId));
    itemQuery.set("realm", String(realmId));
  }
  itemQuery.set("from", `/recipes/${recipe.recipeId}?${recipeQuery}`);

  function addScenario(scenarioKey: string, label: string) {
    const error = craftPlan.add({ recipeId: recipe.recipeId, scenarioKey, crafts: count });
    setPlanError(error ?? "");
    setMessage(error ? "" : `Added ${count.toLocaleString()} crafts of ${recipe.recipeName}${FOREVER ? "" : ` (${label})`}.`);
  }

  const single = projectedScenarios.length === 1;
  const product = recipe.scenarios.findLast((scenario) => scenario.outputIcon) ?? recipe.scenarios.at(-1);
  // Forever recipes have no page on Wowhead, but what they make does.
  const entity: [WowheadType, number] = FOREVER && product?.outputItemId ? ["item", product.outputItemId] : ["spell", recipe.recipeId];
  return (
    // One way to craft leaves room for its charts beside it; several stand side by side above theirs.
    <div className={`tall-page grid gap-3 ${single ? "max-lg:content-start lg:grid-cols-[minmax(26rem,34rem)_minmax(0,1fr)]" : "grid-rows-[auto_auto_1fr]"}`}>
      <div className={single ? "contents lg:flex lg:flex-col lg:gap-3" : "contents"}>
      <header className="panel flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2">
        <ItemIcon icon={product?.outputIcon} quality={product?.outputItemQuality} size={40} fallback={professionIcon(recipe.professionName)} />
        <div className={`mr-auto min-w-0 ${single ? "flex-1 basis-3/4" : ""}`}>
          <h1 className={`page-title ${getItemQualityClass(product?.outputItemQuality)}`}>
            <a href={wowheadUrl(...entity)} data-wowhead={wowheadTooltip(...entity)} target="_blank" rel="noopener noreferrer" className="hover:underline">{recipe.recipeName}</a>
          </h1>
          <Link href={backHref} className="inline-flex min-h-6 items-center text-xs text-accent hover:underline pointer-coarse:min-h-11">← {fromPlan ? "Craft plan" : recipe.professionName}</Link>
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted">Crafts to add
          <input type="number" min={1} max={MAX_CRAFTS} step={1} value={crafts}
            onChange={(event) => { setCrafts(event.target.value); setMessage(""); }}
            aria-invalid={!valid} aria-describedby={!valid ? "craft-count-error" : undefined} className="control w-24" />
        </label>
        <Link href="/craft-plan" className={`button ${single ? "ml-auto" : ""}`}>Craft plan{plan.entries.length ? ` (${plan.entries.length})` : ""}</Link>
        {!valid && <p id="craft-count-error" className="w-full text-right text-negative">Enter a whole number from 1 to 10,000.</p>}
        {message && <p role="status" className="w-full text-right text-positive">{message}</p>}
        {planError && <p role="alert" className="w-full text-right text-negative">{planError}</p>}
        {plan.storage !== "saved" && <p className="w-full text-right text-negative">{plan.storage === "session" ? "This browser blocks storage, so your plan lasts only for this session." : "The saved plan could not be read. Adding a recipe starts a new plan."}</p>}
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,400px),1fr))] gap-3">
        {projectedScenarios.map(({ scenario, scenarioKey, label }) => <ScenarioCard key={scenarioKey} scenario={scenario} title={label}
          crafts={valid ? count : null} canAdd={plan.ready && valid} onAdd={() => addScenario(scenarioKey, label)} itemLinkQuery={itemQuery.toString()} />)}
      </div>
      {single && hasHistory(projectedScenarios[0]) && !historyLoading && !historyFailed && <section className="panel flex flex-1 flex-col p-3 max-lg:order-last" aria-label="Supply">
        <SupplyChart data={projectedScenarios[0].history} range={historyRange} />
      </section>}
      </div>

      <section className="panel flex min-w-0 flex-col" aria-labelledby="recipe-history">
        <div className="panel-head">
          <h2 id="recipe-history" className="mr-auto"><Hint title="Cost and value over time" tip="Built from each item's lowest listing at the time, for one craft and before the auction cut. A price is kept until the item is seen again.">Cost and value</Hint> · {realm.options.find((option) => option.id === realmId)?.label ?? "Your realm"}</h2>
          <div className="text-[13px]"><HistoryLink connectedRealmId={realmId} /></div>
          <TimeRangeTabs value={historyRange} onChange={onHistoryRangeChange} />
        </div>
        {historyFailed ? <div className="flex flex-col items-center gap-3 px-4 py-10 text-muted" role="alert"><p>Price history did not load. The current prices above still hold.</p><button type="button" onClick={onRetryHistory} className="button">Retry history</button></div>
          : <div className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(min(100%,400px),1fr))]">
            {projectedScenarios.map(({ scenario, scenarioKey, label, history: points }) => <ScenarioHistory key={scenarioKey} scenario={scenario} title={label} data={points}
              range={historyRange} loading={historyLoading} recipeId={recipe.recipeId} scenarioKey={scenarioKey} realmId={realmId} withSupply={!single} />)}
          </div>}
      </section>
    </div>
  );
}

function ScenarioCard({ scenario, title, crafts, canAdd, onAdd, itemLinkQuery }: {
  scenario: RankScenario;
  title: string;
  crafts: number | null;
  canAdd: boolean;
  onAdd(): void;
  itemLinkQuery: string;
}) {
  const { cost, outputTotalPrice, outputQuantity, outputMarket } = scenario;
  const profit = netProfit(outputTotalPrice, cost.totalCost);
  return (
    <section className="panel flex min-w-0 flex-col" aria-label={title}>
      <div className="panel-head">
        <h2 className="mr-auto"><RankedText>{title}</RankedText></h2>
        <button type="button" onClick={onAdd} disabled={!canAdd} aria-label={`Add ${title} to plan`} className="button button-primary">
          Add {crafts?.toLocaleString("en-GB") ?? ""} to plan
        </button>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border px-3 py-2.5">
        <Figure label={<Hint title="Profit" tip={`After materials and the 5% auction cut.${FOREVER ? "" : " Bonus crafts and saved materials are not counted."}`}>Profit</Hint>}><span className="text-xl font-semibold"><Money value={profit} signed /></span></Figure>
        <Figure label="Margin"><span className="text-xl font-semibold">{profit === null || !cost.totalCost ? <span className="text-muted">–</span> : `${Math.round(profit / cost.totalCost * 100).toLocaleString("en-GB").replace("-", "−")}%`}</span></Figure>
        {outputMarket && <>
          {outputMarket.typical !== null && <Figure label="Usual price"><Money value={outputMarket.typical * outputQuantity} /></Figure>}
          {outputMarket.change7d !== null && <Figure label="Week"><Change value={outputMarket.change7d} /></Figure>}
          {outputMarket.movedPerDay !== null && <Figure label="Sold a day">{soldText(outputMarket.movedPerDay)}</Figure>}
          {hasShape(outputMarket.spark) && <span className="ml-auto self-center"><Sparkline values={outputMarket.spark} width={96} height={28} /></span>}
        </>}
      </dl>
      <table className="grid-table" aria-label={`${title} materials`}>
        <thead><tr><th scope="col">Material</th><th scope="col" className="num">Units</th><th scope="col" className="num">Each</th><th scope="col" className="num">Total</th></tr></thead>
        <tbody>
          {cost.reagents.map((reagent) => <tr key={reagent.slotIndex}>
            <td className="fill"><span className="flex items-center gap-2"><ItemIcon icon={reagent.icon} quality={reagent.itemQuality} />
              <WowheadLink href={`/items/${reagent.itemId}?${itemLinkQuery}`} type="item" id={reagent.itemId} className={`row-link min-w-0 ${getItemQualityClass(reagent.itemQuality)}`}><ItemName>{reagent.itemName}</ItemName></WowheadLink><Rank value={reagent.qualityRank} />{reagent.fromVendor && <span className="text-xs text-muted">Vendor</span>}</span></td>
            <td className="num">{reagent.quantity}</td>
            <td className="num text-muted"><Money value={reagent.unitPrice} /></td>
            <td className="num"><Money value={reagent.totalPrice} /></td>
          </tr>)}
        </tbody>
        <tfoot className="border-t border-border [&_td]:font-semibold">
          <tr><td colSpan={3}>Materials</td><td className="num"><Money value={cost.totalCost} /></td></tr>
          <tr>
            <td className="fill" colSpan={3}>{scenario.outputItemName ? <span className="flex items-center gap-2 font-normal"><ItemIcon icon={scenario.outputIcon} quality={scenario.outputItemQuality} />
              <WowheadLink href={`/items/${scenario.outputItemId}?${itemLinkQuery}`} type="item" id={scenario.outputItemId!} className={`row-link min-w-0 ${getItemQualityClass(scenario.outputItemQuality)}`}><ItemName>{scenario.outputItemName}</ItemName></WowheadLink>
              {outputQuantity > 1 && <span className="text-muted">×{outputQuantity}</span>}</span> : <span className="font-normal text-muted">Unknown result</span>}</td>
            <td className="num">{outputTotalPrice == null ? <span className="font-normal text-muted">Not listed</span> : <Money value={outputTotalPrice} />}</td>
          </tr>
        </tfoot>
      </table>
      <div className="mt-auto space-y-1 px-3 py-2 text-xs text-muted">
        {crafts !== null && crafts > 1 && <p>{crafts.toLocaleString("en-GB")} crafts: {(crafts * outputQuantity).toLocaleString("en-GB")} output items for {cost.totalCost === null ? "an unknown cost" : formatPrice(cost.totalCost * crafts)}</p>}
        {cost.totalCost === null && <p className="text-negative">Some materials are not for sale.</p>}
        {(scenario.outputVariantCount ?? 0) > 1 && <p>Sells for the lowest of {scenario.outputVariantCount} listed versions.</p>}
      </div>
    </section>
  );
}

function Figure({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <div className="flex flex-col justify-between gap-0.5"><dt className="text-xs text-muted">{label}</dt><dd>{children}</dd></div>;
}

const hasHistory = ({ scenario, history }: { scenario: RankScenario; history: RecipeHistoryPoint[] }) => scenario.outputItemId !== null && history.length > 1;

function SupplyChart({ data, range }: { data: RecipeHistoryPoint[]; range: HistoryRange }) {
  return <HistoryLineChart fill range={range} title="Supply" data={data} compact formatValue={(value) => Math.round(value).toLocaleString("en-GB")}
    series={[{ key: "outputQuantity", label: isDailyHistoryRange(range) ? "Average units listed" : "Units listed", color: "var(--chart-secondary)", type: "bar" }]} />;
}

function ScenarioHistory({ scenario, title, data, range, loading, recipeId, scenarioKey, realmId, withSupply }: {
  scenario: RankScenario;
  title: string;
  data: RecipeHistoryPoint[];
  range: HistoryRange;
  loading: boolean;
  recipeId: number;
  scenarioKey: string;
  realmId: number | null;
  withSupply: boolean;
}) {
  const daily = isDailyHistoryRange(range);
  if (loading) return <p className="grid min-h-96 place-items-center text-muted">Loading history…</p>;
  if (!hasHistory({ scenario, history: data })) return <p className="grid min-h-40 place-items-center text-muted">No history for {title} in this range.</p>;
  return <div className="flex min-w-0 flex-col border-border p-3 not-first:border-l">
    <HistoryLineChart fill range={range} title={title} data={data} formatValue={formatPrice} pinSpikes series={[
      { key: "cost", label: "Materials", color: "var(--chart-secondary)", dash: "5 4" },
      { key: "output", label: "Sells for", color: "var(--accent)" },
    ]} />
    {withSupply && <div className="mt-3 flex flex-1 flex-col"><SupplyChart data={data} range={range} /></div>}
    <div className="mt-2 text-[13px]"><HistoryRecords key={range} range={range}
      rows={data.map((point) => ({ ...point }))}
      filename={`copper-recipe-${recipeId}-${scenarioKey.replaceAll(":", "-")}-${realmId}-${range}`}
      label={`${title} observations`} context={{ recipe_id: recipeId, scenario: scenarioKey, region: marketRegion(), connected_realm_id: realmId ?? "", range, valuation_method: "last_known_item_lows" }}
      columns={[
        { key: "cost", label: "Cost / craft", csvLabel: "cost_per_craft_copper", format: (value) => formatPrice(Number(value)) },
        { key: "output", label: "Output / craft", csvLabel: "output_per_craft_copper", format: (value) => formatPrice(Number(value)) },
        { key: "outputQuantity", label: daily ? "Average units listed" : "Units listed", csvLabel: daily ? "average_output_units_listed" : "output_units_listed" },
      ]} /></div>
  </div>;
}
