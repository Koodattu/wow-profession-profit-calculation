"use client";

import Link from "next/link";
import { useState } from "react";
import WowheadLink from "@/app/WowheadLink";
import { useRecipeValuation } from "@/features/recipe-valuation";
import { netProfit, type Concentration, type RankScenario, type RecipeTraining } from "@/lib/api";
import { craftPlan, MAX_CRAFTS, useCraftPlan, validCraftCount } from "@/lib/craft-plan";
import { concentrationCost, craftingSkill, USUAL_SKILL } from "@/lib/concentration";
import { FOREVER } from "@/lib/game";
import { getItemQualityClass } from "@/lib/item-quality";
import { formatPrice } from "@/lib/money";
import { SOLD_TIP, soldText } from "@/lib/sales";
import { projectRecipeDetail, type ProjectedRecipeScenario } from "@/lib/recipe-scenario-projection";
import type { HistoryRange } from "@/lib/time-ranges";
import Hint from "./Hint";
import ItemIcon from "./ItemIcon";
import { Rank, RankedText } from "./ItemLink";
import ItemName from "./ItemName";
import { Fact } from "./PriceFacts";
import Money from "./Money";
import Panel, { Notice } from "./Panel";

const profitOf = ({ outputTotalPrice, cost }: RankScenario) => netProfit(outputTotalPrice, cost.totalCost);
const PROFIT_TIP = `After materials and the 5% auction cut.${FOREVER ? "" : " Bonus crafts and saved materials are not counted."}`;

/** A recipe with its prices, and the way of crafting it that is on show: the one that earns the most until another is picked. */
export function useCraft(recipeId: number | null, range: HistoryRange, itemId?: number) {
  const valuation = useRecipeValuation(recipeId, range);
  const [picked, setPicked] = useState<string | null>(null);
  const ways = (valuation.recipe ? projectRecipeDetail(valuation.recipe, valuation.history) : [])
    .filter(({ scenario }) => itemId === undefined || scenario.outputItemId === itemId);
  const best = ways.toSorted((a, b) => (profitOf(b.scenario) ?? -Infinity) - (profitOf(a.scenario) ?? -Infinity))[0];
  return { valuation, ways, way: ways.find(({ scenarioKey }) => scenarioKey === picked) ?? best, pick: setPicked };
}

export type Craft = ReturnType<typeof useCraft>;

/** What making the item takes and leaves. It looks the same on item and recipe pages. */
export default function Crafting({ craft: { valuation, ways, way, pick }, itemLinkQuery }: { craft: Craft; itemLinkQuery: string }) {
  const { recipe, status, retry } = valuation;
  if (!recipe || !way) return <Panel title="Crafting">
    {status === "selection-required" ? <Notice>Pick your realm at the top to see what it costs to craft.</Notice>
      : status === "error" ? <Notice alert retry={retry}>Recipe prices did not load.</Notice>
      : <Notice>{status === "loading" ? "Loading recipe prices…" : "This recipe has no prices."}</Notice>}
  </Panel>;
  return <Panel title="Crafting" actions={<Link href={`/professions/${recipe.professionId}`} className="inline-flex min-h-6 items-center text-xs text-accent hover:underline pointer-coarse:min-h-11">{recipe.professionName}</Link>}>
    <div className="grid gap-3 p-3">
      {status === "refresh-error" && <div className="flex flex-wrap items-center gap-3 text-negative" role="alert">
        <p>Prices did not refresh. Showing the last loaded prices.</p><button type="button" onClick={retry} className="button">Retry recipe</button>
      </div>}
      {ways.length > 1 && <Ways ways={ways} current={way.scenarioKey} onPick={pick} />}
      <Receipt scenario={way.scenario} title={way.label} itemLinkQuery={itemLinkQuery} />
      {recipe.concentration && way.scenarioKey === "rank:1:2" && <ConcentrationUse recipeId={recipe.recipeId} concentration={recipe.concentration} ways={ways} />}
      {recipe.training && <Training training={recipe.training} />}
      <AddToPlan key={recipe.recipeId} recipeId={recipe.recipeId} recipeName={recipe.recipeName} way={way} />
    </div>
  </Panel>;
}

/** What raising this craft to rank 2 takes at the visitor's own skill, and what each point earns. */
function ConcentrationUse({ recipeId, concentration, ways }: { recipeId: number; concentration: Concentration; ways: ProjectedRecipeScenario[] }) {
  const { value: skills } = craftingSkill.use();
  const skill = skills[recipeId] ?? Math.round(concentration.difficulty * USUAL_SKILL);
  const points = concentrationCost(concentration, skill);
  const profit = (key: string) => { const way = ways.find(({ scenarioKey }) => scenarioKey === key); return way ? profitOf(way.scenario) : null; };
  const lifted = profit("rank:1:2");
  const gain = lifted === null ? null : lifted - Math.max(0, profit("rank:1:1") ?? 0);
  return <dl className="border-t border-border pt-2">
    <Fact label={<label htmlFor="crafting-skill"><Hint title="Your skill" tip="The skill the crafting window shows for this recipe with rank 1 materials. It is remembered for this recipe.">Your skill</Hint></label>}>
      <input id="crafting-skill" type="number" min={0} max={9999} step={1} inputMode="numeric" value={skills[recipeId] ?? ""} placeholder={String(skill)} className="control h-7 w-20 px-2 text-right pointer-coarse:h-11"
        onChange={(event) => { const rest = { ...craftingSkill.get() }; delete rest[recipeId]; const next = Math.floor(Number(event.target.value)); craftingSkill.set(next > 0 ? { ...rest, [recipeId]: Math.min(9999, next) } : rest); }} /> <span className="text-muted">of {concentration.difficulty}</span></Fact>
    <Fact label={<Hint title="Concentration" tip="For one craft, before anything Ingenuity gives back.">Concentration</Hint>}>{points === 0 ? "Not needed" : points.toLocaleString("en-GB")}</Fact>
    {points > 0 && gain !== null && <Fact label={<Hint title="Profit per point" tip="What concentration adds to the profit of one craft, for each point.">Profit per point</Hint>}><Money value={Math.round(gain / points)} signed /></Fact>}
  </dl>;
}

const hoursOrDays = (hours: number) => { const [count, unit] = hours >= 24 && hours % 24 === 0 ? [hours / 24, "day"] : [hours, "hour"]; return `${count} ${unit}${count === 1 ? "" : "s"}`; };

/** Which skill the recipe is for and where it is learned, in WoW Forever. */
function Training({ training: { yellowAt, greyAt, cooldownHours, taughtBy } }: { training: RecipeTraining }) {
  return <dl className="border-t border-border pt-2">
    {taughtBy && <Fact label="Learned from"><Link href={`/items/${taughtBy.item.id}`} className={`inline-block max-w-52 align-bottom hover:underline ${getItemQualityClass(taughtBy.item.itemQuality)}`}><ItemName>{taughtBy.item.name}</ItemName></Link></Fact>}
    {taughtBy && <Fact label="Its price">{taughtBy.price === null ? <span className="text-muted">Not listed</span> : <Money value={taughtBy.price} />}</Fact>}
    {taughtBy && taughtBy.skill > 0 && <Fact label="Needs skill">{taughtBy.skill}</Fact>}
    {greyAt > 0 && <Fact label="Skill points"><SkillRange yellowAt={yellowAt} greyAt={greyAt} /></Fact>}
    {cooldownHours > 0 && <Fact label="Cooldown">{hoursOrDays(cooldownHours)}</Fact>}
  </dl>;
}

/** Skill at which the recipe turns yellow, green and grey, in the game's own colours. */
export function SkillRange({ yellowAt, greyAt }: { yellowAt: number; greyAt: number }) {
  const greenAt = Math.floor((yellowAt + greyAt) / 2);
  return <Hint underline={false} title="Skill points" tip={`Every craft gives a point below ${yellowAt}. Fewer do from ${yellowAt}, few from ${greenAt} and none from ${greyAt}.`}>
    <span className="inline-flex gap-1.5"><span className="text-(--gold)">{yellowAt}</span><span className="text-positive">{greenAt}</span><span className="text-muted">{greyAt}</span></span></Hint>;
}

/** Warns when more is crafted than the market takes in a day. */
export function SellsLess({ scenario: { outputMarket }, units }: { scenario: RankScenario; units: number }) {
  const sold = outputMarket?.movedPerDay;
  return sold == null || units <= sold ? null : <span className="block text-xs text-negative"><Hint title="Sold a day" tip={SOLD_TIP}>Only {soldText(sold)} sell a day</Hint></span>;
}

function AddToPlan({ recipeId, recipeName, way }: { recipeId: number; recipeName: string; way: ProjectedRecipeScenario }) {
  const plan = useCraftPlan();
  const [crafts, setCrafts] = useState("1");
  const [message, setMessage] = useState("");
  const [planError, setPlanError] = useState("");
  const count = Number(crafts);
  const valid = validCraftCount(count);
  function add() {
    const error = craftPlan.add({ recipeId, scenarioKey: way.scenarioKey, crafts: count });
    setPlanError(error ?? "");
    setMessage(error ? "" : `Added ${count.toLocaleString("en-GB")} ${count === 1 ? "craft" : "crafts"} of ${recipeName}${FOREVER ? "" : ` (${way.label})`}.`);
  }
  return <>
    <div className="flex gap-2">
      <input type="number" min={1} max={MAX_CRAFTS} step={1} value={crafts} aria-label="Crafts to add"
        onChange={(event) => { setCrafts(event.target.value); setMessage(""); }}
        aria-invalid={!valid} aria-describedby={!valid ? "craft-count-error" : undefined} className="control w-20" />
      <button type="button" onClick={add} disabled={!plan.ready || !valid} aria-label={`Add ${way.label} to plan`} className="button button-primary flex-1 justify-center">Add to plan</button>
      {plan.entries.length > 0 && <Link href="/craft-plan" className="button">Craft plan ({plan.entries.length})</Link>}
    </div>
    <CraftNotes scenario={way.scenario} crafts={valid ? count : null} />
    {!valid && <p id="craft-count-error" className="text-negative">Enter a whole number from 1 to 10,000.</p>}
    {message && <p role="status" className="text-positive">{message}</p>}
    {planError && <p role="alert" className="text-negative">{planError}</p>}
    {plan.storage !== "saved" && <p className="text-negative">{plan.storage === "session" ? "This browser blocks storage, so your plan lasts only for this session." : "The saved plan could not be read. Adding a recipe starts a new plan."}</p>}
  </>;
}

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
  // An enchant put straight on gear cannot be sold.
  const sellable = scenario.outputItemId !== null;
  return <table className="receipt" aria-label={`${title} cost and profit`}>
    <tbody>
      {cost.reagents.map((reagent) => <tr key={reagent.slotIndex} className={reagent.quantity > 1 ? "h-10" : undefined}>
        <td className="w-px pr-2 text-muted">{reagent.quantity}×</td>
        <td className="w-full max-w-0"><span className="flex items-center gap-2"><ItemIcon icon={reagent.icon} quality={reagent.itemQuality} />
          <WowheadLink href={`/items/${reagent.itemId}?${itemLinkQuery}`} about={["item", reagent.itemId]} className={`row-link min-w-0 ${getItemQualityClass(reagent.itemQuality)}`}><ItemName>{reagent.itemName}</ItemName></WowheadLink><Rank value={reagent.qualityRank} />{reagent.fromVendor && <span className="text-xs text-muted">Vendor</span>}</span></td>
        <td className="num"><Money value={reagent.totalPrice} />{reagent.quantity > 1 && <Each price={reagent.unitPrice} />}</td>
      </tr>)}
    </tbody>
    <tbody>
      <tr className="font-semibold"><th scope="row" colSpan={2}>Materials</th><td className="num"><Money value={cost.totalCost} />{outputQuantity > 1 && cost.totalCost !== null && <Each price={cost.totalCost / outputQuantity} />}</td></tr>
      {sellable && <tr className="font-semibold"><th scope="row" colSpan={2}>Sells for{outputQuantity > 1 && <span className="font-normal text-muted"> ×{outputQuantity}</span>}</th><td className="num">{outputTotalPrice === null ? <span className="font-normal text-muted">Not listed</span> : <><Money value={outputTotalPrice} />{outputQuantity > 1 && <Each price={outputTotalPrice / outputQuantity} />}</>}</td></tr>}
      {outputTotalPrice !== null && <tr className="text-muted"><th scope="row" colSpan={2}>Auction cut</th><td className="num"><Money value={netProfit(outputTotalPrice, outputTotalPrice)} /></td></tr>}
    </tbody>
    {sellable && <tbody>
      <tr className="text-xl font-semibold"><th scope="row" colSpan={2}><Hint title="Profit" tip={PROFIT_TIP}>Profit</Hint>{profit !== null && cost.totalCost ? <span className="ml-2 text-[13px] font-normal text-muted">{Math.round(profit / cost.totalCost * 100).toLocaleString("en-GB").replace("-", "−")}% margin</span> : null}</th><td className="num"><Money value={profit} signed /></td></tr>
    </tbody>}
  </table>;
}

/** Under a line's total, what one piece of it costs. */
export function Each({ price }: { price: number | null }) {
  return price === null ? null : <span className="block text-xs leading-tight font-normal text-muted"><Money value={Math.round(price)} /> each</span>;
}

function CraftNotes({ scenario, crafts }: { scenario: RankScenario; crafts: number | null }) {
  const { cost, outputQuantity, outputVariantCount } = scenario;
  return <div className="space-y-1 text-xs text-muted empty:hidden">
    {crafts !== null && crafts > 1 && <p>{crafts.toLocaleString("en-GB")} crafts: {(crafts * outputQuantity).toLocaleString("en-GB")} output items for {cost.totalCost === null ? "an unknown cost" : formatPrice(cost.totalCost * crafts)}</p>}
    {cost.totalCost === null && <p className="text-negative">{cost.reagentsComplete === false ? "This recipe needs more than the materials listed here, so its cost is unknown." : "Some materials are not for sale."}</p>}
    {crafts !== null && <SellsLess scenario={scenario} units={crafts * outputQuantity} />}
    {(outputVariantCount ?? 0) > 1 && <p>Sells for the lowest of {outputVariantCount} listed versions.</p>}
  </div>;
}
