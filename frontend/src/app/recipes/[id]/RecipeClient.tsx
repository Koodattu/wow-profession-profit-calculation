"use client";

import Link from "next/link";
import { useState } from "react";
import { fetchItemInsights, netProfit, type RankScenario, type RecipeHistoryPoint, type RecipeProfitResult } from "@/lib/api";
import { FOREVER, marketRegion } from "@/lib/game";
import { professionIcon } from "@/lib/game-icons";
import WowheadLink from "@/app/WowheadLink";
import ItemUses from "@/app/items/[id]/ItemUses";
import { DetailPage } from "@/components/Detail";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import { Rank, RankedText } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import Panel from "@/components/Panel";
import PriceFacts from "@/components/PriceFacts";
import { formatPrice } from "@/lib/money";
import { getItemQualityClass } from "@/lib/item-quality";
import TimeRangeTabs from "@/app/TimeRangeTabs";
import HistoryLineChart from "@/app/HistoryLineChart";
import HistoryLink from "@/app/HistoryLink";
import { isDailyHistoryRange, type HistoryRange } from "@/lib/time-ranges";
import { useSelectedRealm } from "@/lib/selected-realm";
import { useApi } from "@/lib/use-api";
import { projectRecipeDetail, type ProjectedRecipeScenario } from "@/lib/recipe-scenario-projection";
import { craftPlan, useCraftPlan, validCraftCount, MAX_CRAFTS } from "@/lib/craft-plan";
import MaterialPrices from "./MaterialPrices";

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
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const plan = useCraftPlan();
  const [picked, setPicked] = useState<string | null>(null);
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

  const ways = projectRecipeDetail(recipe, history);
  // The way that earns the most, until another one is picked.
  const best = ways.toSorted((a, b) => (profitOf(b.scenario) ?? -Infinity) - (profitOf(a.scenario) ?? -Infinity))[0];
  const way = ways.find(({ scenarioKey }) => scenarioKey === picked) ?? best;
  const product = way?.scenario.outputIcon ? way.scenario : recipe.scenarios.findLast((scenario) => scenario.outputIcon) ?? way?.scenario;
  const outputId = way?.scenario.outputItemId ?? null;
  const market = useApi(outputId === null ? null : `${marketRegion()}:${outputId}`, () => fetchItemInsights(outputId!));
  // The answer for another rank stays around while the next one loads.
  const insights = market.loading || market.failed ? null : market.data;
  return <DetailPage name={recipe.recipeName} icon={product?.outputIcon} quality={product?.outputItemQuality} fallback={professionIcon(recipe.professionName)}
    back={{ href: backHref, label: fromPlan ? "Craft plan" : recipe.professionName }}
    // Forever recipes have no page on Wowhead, but what they make does.
    wowhead={FOREVER && product?.outputItemId ? ["item", product.outputItemId] : ["spell", recipe.recipeId]}
    actions={<Link href="/craft-plan" className="button">Craft plan{plan.entries.length ? ` (${plan.entries.length})` : ""}</Link>}
    card={way && <>
      {ways.length > 1 && <Ways ways={ways} current={way.scenarioKey} onPick={setPicked} />}
      <Receipt scenario={way.scenario} title={way.label} itemLinkQuery={itemQuery.toString()} />
      <div className="flex gap-2">
        <input type="number" min={1} max={MAX_CRAFTS} step={1} value={crafts} aria-label="Crafts to add"
          onChange={(event) => { setCrafts(event.target.value); setMessage(""); }}
          aria-invalid={!valid} aria-describedby={!valid ? "craft-count-error" : undefined} className="control w-20" />
        <button type="button" onClick={() => addScenario(way.scenarioKey, way.label)} disabled={!plan.ready || !valid} aria-label={`Add ${way.label} to plan`} className="button button-primary flex-1 justify-center">Add to plan</button>
      </div>
      <CraftNotes scenario={way.scenario} crafts={valid ? count : null} />
      {!valid && <p id="craft-count-error" className="text-negative">Enter a whole number from 1 to 10,000.</p>}
      {message && <p role="status" className="text-positive">{message}</p>}
      {planError && <p role="alert" className="text-negative">{planError}</p>}
      {plan.storage !== "saved" && <p className="text-negative">{plan.storage === "session" ? "This browser blocks storage, so your plan lasts only for this session." : "The saved plan could not be read. Adding a recipe starts a new plan."}</p>}
    </>}
    aside={way?.scenario.outputItemName && <>
      <Panel title="Selling it"><div className="px-3 py-2">
        <div className="link-row -mx-1.5 mb-1 flex min-h-8 items-center gap-2 rounded px-1.5"><ItemIcon icon={way.scenario.outputIcon} quality={way.scenario.outputItemQuality} />
          <WowheadLink href={`/items/${way.scenario.outputItemId}?${itemQuery}`} type="item" id={way.scenario.outputItemId!} className={`row-link min-w-0 ${getItemQualityClass(way.scenario.outputItemQuality)}`}><ItemName>{way.scenario.outputItemName}</ItemName></WowheadLink></div>
        {insights && <PriceFacts insights={insights} />}
      </div></Panel>
      {insights && insights.usedIn.length > 0 && <ItemUses insights={{ ...insights, craftedBy: [] }} />}
    </>}>
    <section className="panel" aria-labelledby="recipe-history">
      <div className="panel-head">
        <h2 id="recipe-history" className="mr-auto"><Hint title="Cost and value over time" tip="Built from each item's lowest listing at the time, for one craft and before the auction cut. A price is kept until the item is seen again.">Cost and value</Hint> · {realm.options.find((option) => option.id === realmId)?.label ?? "Your realm"}</h2>
        <div className="text-[13px]"><HistoryLink connectedRealmId={realmId} /></div>
        <TimeRangeTabs value={historyRange} onChange={onHistoryRangeChange} />
      </div>
      {historyFailed ? <div className="flex flex-col items-center gap-3 px-4 py-10 text-muted" role="alert"><p>Price history did not load. The current prices still hold.</p><button type="button" onClick={onRetryHistory} className="button">Retry history</button></div>
        : historyLoading ? <p className="grid min-h-105 place-items-center text-muted">Loading history…</p>
        : !way || !hasHistory(way) ? <p className="grid min-h-40 place-items-center text-muted">No history for {way?.label ?? recipe.recipeName} in this range.</p>
        : <div className="p-3"><HistoryLineChart key={way.scenarioKey} range={historyRange} title={way.label} data={way.history} formatValue={formatPrice} pinSpikes series={[
          { key: "cost", label: "Materials", color: "var(--chart-secondary)", dash: "5 4" },
          { key: "output", label: "Sells for", color: "var(--accent)" },
          { key: "outputQuantity", label: unitsLabel(historyRange), color: "var(--muted)", type: "supply" },
        ]} /></div>}
    </section>
    {way && <MaterialPrices reagents={way.scenario.cost.reagents} range={historyRange} realmId={realmId} itemLinkQuery={itemQuery.toString()} />}
  </DetailPage>;
}

const profitOf = ({ outputTotalPrice, cost }: RankScenario) => netProfit(outputTotalPrice, cost.totalCost);
const hasHistory = ({ scenario, history }: ProjectedRecipeScenario) => scenario.outputItemId !== null && history.length > 1 && history.some(({ cost, output }) => cost !== null || output !== null);
const unitsLabel = (range: HistoryRange) => isDailyHistoryRange(range) ? "Average units listed" : "Units listed";
const PROFIT_TIP = `After materials and the 5% auction cut.${FOREVER ? "" : " Bonus crafts and saved materials are not counted."}`;

/** Every rank or input this can be crafted with. The picked one fills the rest of the page. */
function Ways({ ways, current, onPick }: { ways: ProjectedRecipeScenario[]; current: string; onPick(scenarioKey: string): void }) {
  return <section aria-labelledby="recipe-ways">
    <h2 id="recipe-ways" className="sr-only">Ways to craft</h2>
    <div className="scroll-area max-h-80 divide-y divide-border rounded border border-border">
      {ways.map(({ scenario, scenarioKey, label }) => <button key={scenarioKey} type="button" aria-pressed={scenarioKey === current} onClick={() => onPick(scenarioKey)}
        className={`flex min-h-8 w-full items-center justify-between gap-3 px-2.5 text-left text-[13px] hover:bg-card-hover pointer-coarse:min-h-11 ${scenarioKey === current ? "bg-card-hover font-semibold shadow-[inset_0_0_0_1px_var(--accent)]" : ""}`}>
        <span className="flex items-center gap-1"><RankedText>{label}</RankedText></span><Money value={profitOf(scenario)} signed /></button>)}
    </div>
  </section>;
}

/** Materials, sale and profit as one short column of sums. */
function Receipt({ scenario, title, itemLinkQuery }: { scenario: RankScenario; title: string; itemLinkQuery: string }) {
  const { cost, outputTotalPrice, outputQuantity } = scenario;
  const profit = profitOf(scenario);
  return <table className="receipt" aria-label={`${title} cost and profit`}>
    <tbody>
      {cost.reagents.map((reagent) => <tr key={reagent.slotIndex}>
        <td className="w-px pr-2 text-muted">{reagent.quantity}×</td>
        <td className="w-full max-w-0"><span className="flex items-center gap-2"><ItemIcon icon={reagent.icon} quality={reagent.itemQuality} />
          <WowheadLink href={`/items/${reagent.itemId}?${itemLinkQuery}`} type="item" id={reagent.itemId} className={`row-link min-w-0 ${getItemQualityClass(reagent.itemQuality)}`}><ItemName>{reagent.itemName}</ItemName></WowheadLink><Rank value={reagent.qualityRank} />{reagent.fromVendor && <span className="text-xs text-muted">Vendor</span>}</span></td>
        <td className="num"><Money value={reagent.totalPrice} /></td>
      </tr>)}
    </tbody>
    <tbody>
      <tr className="font-semibold"><th scope="row" colSpan={2}>Materials</th><td className="num"><Money value={cost.totalCost} /></td></tr>
      <tr className="font-semibold"><th scope="row" colSpan={2}>Sells for{outputQuantity > 1 && <span className="font-normal text-muted"> ×{outputQuantity}</span>}</th><td className="num">{outputTotalPrice === null ? <span className="font-normal text-muted">Not listed</span> : <Money value={outputTotalPrice} />}</td></tr>
      {outputTotalPrice !== null && <tr className="text-muted"><th scope="row" colSpan={2}>Auction cut</th><td className="num"><Money value={netProfit(outputTotalPrice, outputTotalPrice)} /></td></tr>}
    </tbody>
    <tbody>
      <tr className="text-xl font-semibold"><th scope="row" colSpan={2}><Hint title="Profit" tip={PROFIT_TIP}>Profit</Hint>{profit !== null && cost.totalCost ? <span className="ml-2 text-[13px] font-normal text-muted">{Math.round(profit / cost.totalCost * 100).toLocaleString("en-GB").replace("-", "−")}% margin</span> : null}</th><td className="num"><Money value={profit} signed /></td></tr>
    </tbody>
  </table>;
}

function CraftNotes({ scenario, crafts }: { scenario: RankScenario; crafts: number | null }) {
  const { cost, outputQuantity, outputVariantCount } = scenario;
  return <div className="space-y-1 text-xs text-muted empty:hidden">
    {crafts !== null && crafts > 1 && <p>{crafts.toLocaleString("en-GB")} crafts: {(crafts * outputQuantity).toLocaleString("en-GB")} output items for {cost.totalCost === null ? "an unknown cost" : formatPrice(cost.totalCost * crafts)}</p>}
    {cost.totalCost === null && <p className="text-negative">Some materials are not for sale.</p>}
    {(outputVariantCount ?? 0) > 1 && <p>Sells for the lowest of {outputVariantCount} listed versions.</p>}
  </div>;
}
