"use client";

import Link from "next/link";
import { useState } from "react";
import { netProfit, type RankScenario, type RecipeHistoryPoint, type RecipeProfitResult } from "@/lib/api";
import { FOREVER, marketRegion } from "@/lib/game";
import { professionIcon } from "@/lib/game-icons";
import WowheadLink from "@/app/WowheadLink";
import Change from "@/components/Change";
import { DetailPage, DetailRecords, Fact } from "@/components/Detail";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import { Rank, RankedText } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import { formatPrice } from "@/lib/money";
import { getItemQualityClass } from "@/lib/item-quality";
import TimeRangeTabs from "@/app/TimeRangeTabs";
import HistoryLineChart from "@/app/HistoryLineChart";
import HistoryLink from "@/app/HistoryLink";
import { isDailyHistoryRange, type HistoryRange } from "@/lib/time-ranges";
import { soldText } from "@/lib/sales";
import { useSelectedRealm } from "@/lib/selected-realm";
import { projectRecipeDetail, type ProjectedRecipeScenario } from "@/lib/recipe-scenario-projection";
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
  return <DetailPage name={recipe.recipeName} icon={product?.outputIcon} quality={product?.outputItemQuality} fallback={professionIcon(recipe.professionName)}
    back={{ href: backHref, label: fromPlan ? "Craft plan" : recipe.professionName }}
    // Forever recipes have no page on Wowhead, but what they make does.
    wowhead={FOREVER && product?.outputItemId ? ["item", product.outputItemId] : ["spell", recipe.recipeId]}
    facts={way && <CraftFacts scenario={way.scenario} />}
    actions={<Link href="/craft-plan" className="button">Craft plan{plan.entries.length ? ` (${plan.entries.length})` : ""}</Link>}>
    {way && <div className="detail-side">
      {ways.length > 1 && <Ways ways={ways} current={way.scenarioKey} onPick={setPicked} />}
      <section className="panel" aria-label={way.label}>
        <div className="panel-head">
          <h2 className="mr-auto"><RankedText>{way.label}</RankedText></h2>
          <label className="flex items-center gap-2 text-[13px] text-muted">Crafts to add
            <input type="number" min={1} max={MAX_CRAFTS} step={1} value={crafts}
              onChange={(event) => { setCrafts(event.target.value); setMessage(""); }}
              aria-invalid={!valid} aria-describedby={!valid ? "craft-count-error" : undefined} className="control h-7 w-20" />
          </label>
          <button type="button" onClick={() => addScenario(way.scenarioKey, way.label)} disabled={!plan.ready || !valid} aria-label={`Add ${way.label} to plan`} className="button button-primary">Add to plan</button>
        </div>
        {!valid && <p id="craft-count-error" className="px-3 pt-2 text-negative">Enter a whole number from 1 to 10,000.</p>}
        {message && <p role="status" className="px-3 pt-2 text-positive">{message}</p>}
        {planError && <p role="alert" className="px-3 pt-2 text-negative">{planError}</p>}
        {plan.storage !== "saved" && <p className="px-3 pt-2 text-negative">{plan.storage === "session" ? "This browser blocks storage, so your plan lasts only for this session." : "The saved plan could not be read. Adding a recipe starts a new plan."}</p>}
        <CraftMaterials scenario={way.scenario} title={way.label} crafts={valid ? count : null} itemLinkQuery={itemQuery.toString()} />
      </section>
    </div>}
    <section className="panel detail-chart" aria-labelledby="recipe-history">
      <div className="panel-head">
        <h2 id="recipe-history" className="mr-auto"><Hint title="Cost and value over time" tip="Built from each item's lowest listing at the time, for one craft and before the auction cut. A price is kept until the item is seen again.">Cost and value</Hint> · {realm.options.find((option) => option.id === realmId)?.label ?? "Your realm"}</h2>
        <div className="text-[13px]"><HistoryLink connectedRealmId={realmId} /></div>
        <TimeRangeTabs value={historyRange} onChange={onHistoryRangeChange} />
      </div>
      {historyFailed ? <div className="flex flex-col items-center gap-3 px-4 py-10 text-muted" role="alert"><p>Price history did not load. The current prices still hold.</p><button type="button" onClick={onRetryHistory} className="button">Retry history</button></div>
        : historyLoading ? <p className="grid min-h-96 place-items-center text-muted">Loading history…</p>
        : !way || !hasHistory(way) ? <p className="grid min-h-40 place-items-center text-muted">No history for {way?.label ?? recipe.recipeName} in this range.</p>
        : <div className="flex flex-1 flex-col p-3"><HistoryLineChart key={way.scenarioKey} range={historyRange} title={way.label} data={way.history} formatValue={formatPrice} pinSpikes series={[
          { key: "cost", label: "Materials", color: "var(--chart-secondary)", dash: "5 4" },
          { key: "output", label: "Sells for", color: "var(--accent)" },
          { key: "outputQuantity", label: unitsLabel(historyRange), color: "var(--muted)", type: "supply" },
        ]} /></div>}
    </section>
    {way && hasHistory(way) && !historyLoading && !historyFailed && <DetailRecords id={`${way.scenarioKey}:${historyRange}`} range={historyRange}
      rows={way.history.map((point) => ({ ...point }))}
      filename={`copper-recipe-${recipe.recipeId}-${way.scenarioKey.replaceAll(":", "-")}-${realmId}-${historyRange}`}
      label={`${way.label} observations`} context={{ recipe_id: recipe.recipeId, scenario: way.scenarioKey, region: marketRegion(), connected_realm_id: realmId ?? "", range: historyRange, valuation_method: "last_known_item_lows" }}
      columns={[
        { key: "cost", label: "Cost / craft", csvLabel: "cost_per_craft_copper", format: (value) => formatPrice(Number(value)) },
        { key: "output", label: "Output / craft", csvLabel: "output_per_craft_copper", format: (value) => formatPrice(Number(value)) },
        { key: "outputQuantity", label: unitsLabel(historyRange), csvLabel: isDailyHistoryRange(historyRange) ? "average_output_units_listed" : "output_units_listed" },
      ]} />}
  </DetailPage>;
}

const profitOf = ({ outputTotalPrice, cost }: RankScenario) => netProfit(outputTotalPrice, cost.totalCost);
const hasHistory = ({ scenario, history }: ProjectedRecipeScenario) => scenario.outputItemId !== null && history.length > 1;
const unitsLabel = (range: HistoryRange) => isDailyHistoryRange(range) ? "Average units listed" : "Units listed";
const PROFIT_TIP = `After materials and the 5% auction cut.${FOREVER ? "" : " Bonus crafts and saved materials are not counted."}`;

function Margin({ scenario }: { scenario: RankScenario }) {
  const profit = profitOf(scenario);
  return profit === null || !scenario.cost.totalCost ? <span className="text-muted">–</span> : `${Math.round(profit / scenario.cost.totalCost * 100).toLocaleString("en-GB").replace("-", "−")}%`;
}

function CraftFacts({ scenario }: { scenario: RankScenario }) {
  const { outputMarket: market, outputQuantity } = scenario;
  return <>
    <Fact label={<Hint title="Profit" tip={PROFIT_TIP}>Profit</Hint>} wide><span className="text-xl font-semibold"><Money value={profitOf(scenario)} signed /></span></Fact>
    <Fact label="Margin"><Margin scenario={scenario} /></Fact>
    <Fact label="Materials"><Money value={scenario.cost.totalCost} /></Fact>
    <Fact label="Sells for"><Money value={scenario.outputTotalPrice} /></Fact>
    {market && market.typical !== null && <Fact label="Usual price"><Money value={market.typical * outputQuantity} /></Fact>}
    {market && market.change7d !== null && <Fact label="Week"><Change value={market.change7d} /></Fact>}
    {market && market.movedPerDay !== null && <Fact label="Sold a day">{soldText(market.movedPerDay)}</Fact>}
  </>;
}

/** Every rank or input this can be crafted with, side by side. The picked one fills the rest of the page. */
function Ways({ ways, current, onPick }: { ways: ProjectedRecipeScenario[]; current: string; onPick(scenarioKey: string): void }) {
  return <section className="panel" aria-labelledby="recipe-ways">
    <div className="panel-head"><h2 id="recipe-ways">Ways to craft</h2></div>
    <div className="scroll-area max-h-80"><table className="grid-table">
      <thead><tr><th scope="col">Quality</th><th scope="col" className="num">Materials</th><th scope="col" className="num">Sells for</th><th scope="col" className="num"><Hint title="Profit" tip={PROFIT_TIP}>Profit</Hint></th><th scope="col" className="num">Margin</th></tr></thead>
      <tbody>{ways.map(({ scenario, scenarioKey, label }) => <tr key={scenarioKey} className={scenarioKey === current ? "bg-card-hover" : ""}>
        <th scope="row"><button type="button" aria-pressed={scenarioKey === current} onClick={() => onPick(scenarioKey)}
          className={`row-link flex h-full w-full items-center gap-1 text-left ${scenarioKey === current ? "font-semibold" : "font-normal"}`}><RankedText>{label}</RankedText></button></th>
        <td className="num"><Money value={scenario.cost.totalCost} /></td><td className="num"><Money value={scenario.outputTotalPrice} /></td>
        <td className="num font-medium"><Money value={profitOf(scenario)} signed /></td><td className="num"><Margin scenario={scenario} /></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function CraftMaterials({ scenario, title, crafts, itemLinkQuery }: { scenario: RankScenario; title: string; crafts: number | null; itemLinkQuery: string }) {
  const { cost, outputTotalPrice, outputQuantity } = scenario;
  return <>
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
  </>;
}
