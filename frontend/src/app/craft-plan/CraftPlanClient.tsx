"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Each, SellsLess } from "@/components/Crafting";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import { Rank, RankedText } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Materials from "@/components/Materials";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import TransferButton from "@/components/TransferButton";
import { auctionatorList } from "@/lib/auctionator";
import { MAX_OWNED, ownedMaterials } from "@/lib/owned-materials";
import { FOREVER } from "@/lib/game";
import { craftPlan, planEntryKey, useCraftPlan, validCraftCount, MAX_CRAFTS, type CraftPlanEntry } from "@/lib/craft-plan";
import { usePlanPrices, valueCraftPlan, type PlanMaterial } from "@/features/craft-plan";
import type { CraftCost } from "@/lib/api";
import WowheadLink from "@/app/WowheadLink";
import { professionIcon } from "@/lib/game-icons";
import { getItemQualityClass } from "@/lib/item-quality";
import { NORMAL_SCENARIOS } from "@/lib/recipe-scenario-projection";

/** Saving less than this is not worth another craft. */
const WORTH_CRAFTING = 0.95;

export default function CraftPlanClient() {
  const plan = useCraftPlan();
  const prices = usePlanPrices(plan.entries);
  const { value: owned } = ownedMaterials.use();
  const valuation = valueCraftPlan(plan.entries, prices.recipes ?? [], { depths: prices.depths, owned });
  const [removed, setRemoved] = useState<CraftPlanEntry | null>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const recipesHeading = useRef<HTMLHeadingElement>(null);
  const previousRemoval = useRef<CraftPlanEntry | null>(null);
  const [actionError, setActionError] = useState("");
  const [copy, setCopy] = useState<{ text: string; ok: boolean; done: string } | null>(null);
  useEffect(() => {
    if (removed) undoButton.current?.focus();
    else if (previousRemoval.current) recipesHeading.current?.focus();
    previousRemoval.current = removed;
  }, [removed]);
  const realmName = prices.realm.options.find((option) => option.id === prices.realm.selectedId)?.label;
  const toBuy = valuation.materials.filter((material) => material.buy > 0);
  const listed = toBuy.filter((material) => !material.fromVendor);
  const shoppingText = [
    "Copper craft plan, shopping list",
    `${FOREVER ? "Auction house" : "Realm"}: ${realmName ?? "not selected"}`,
    ...toBuy.map((material) => `${material.buy} × ${material.itemName}${material.qualityRank ? ` R${material.qualityRank}` : ""} (item ${material.itemId})${material.fromVendor ? ", from a vendor" : ""}`),
  ].join("\n");

  const auctionatorText = auctionatorList("Copper", listed.map(({ itemName, qualityRank, buy }) => ({ name: itemName, qualityRank, quantity: buy })));

  async function copyList(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); setCopy({ text, ok: true, done }); }
    catch { setCopy({ text, ok: false, done }); }
  }

  function remove(entry: CraftPlanEntry) {
    craftPlan.remove(planEntryKey(entry));
    setRemoved(entry);
    setActionError("");
  }

  function craft(material: PlanMaterial, { recipeId, scenarioKey, outputQuantity }: CraftCost) {
    setActionError(craftPlan.add({ recipeId, scenarioKey, crafts: Math.ceil(material.buy / outputQuantity) }) ?? "");
  }

  const totals = prices.recipes ? valuation : { cost: null, output: null, profit: null };
  return <div className="grid gap-3">
    <header className="panel flex flex-wrap items-center gap-x-6 gap-y-1 px-2.5 py-1">
      <h1 className="font-title text-lg leading-none">Craft plan</h1>
      {plan.entries.length > 0 && <>
        <dl aria-label="Plan totals" className="mr-auto flex flex-wrap gap-x-6 gap-y-1">
          <Total label="Materials" value={totals.cost} />
          <Total label="Sells for" value={totals.output} />
          <Total label={<Hint title="Profit" tip={`After all materials, also those you own, and the 5% auction cut. Large amounts use up the cheapest listings first.${FOREVER ? "" : " Bonus crafts and concentration are not counted."}`}>Profit</Hint>} value={totals.profit} profit />
        </dl>
        <button type="button" className="button" onClick={prices.refresh} disabled={prices.loading || prices.realm.status === "selection-required"}
          title={prices.loadedAt ? `Prices loaded at ${prices.loadedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : undefined}>
          {prices.loading ? "Loading prices…" : prices.failed ? "Retry prices" : "Refresh prices"}
        </button>
      </>}
      {plan.ready && <span className={plan.entries.length > 0 ? undefined : "ml-auto"}><TransferButton /></span>}
    </header>

    {plan.storage !== "saved" && <p role="alert" className="text-negative">{plan.storage === "session"
      ? "This browser blocks storage, so your plan lasts only for this session."
      : "The saved plan could not be read. Adding a recipe starts a new plan."}</p>}
    {removed && <div className="flex flex-wrap items-center gap-3" role="status">
      <span>Recipe removed.</span>
      <button ref={undoButton} type="button" className="button" onClick={() => {
        const error = craftPlan.add(removed);
        setActionError(error ?? "");
        if (!error) setRemoved(null);
      }}>Undo remove</button>
    </div>}
    {actionError && <p role="alert" className="text-negative">{actionError}</p>}

    {!plan.ready ? <p className="text-muted" role="status">Loading your plan…</p>
      : plan.entries.length === 0 ? <div className="panel"><Notice>
        <p>Add recipes to get one combined shopping list and the total profit.</p>
        <Link href="/professions" className="button button-primary mt-3">Browse professions</Link>
      </Notice></div> : <>
        {prices.realm.status === "selection-required" && <p className="text-muted">Pick your realm at the top to price this plan.</p>}
        {prices.failed && <p role="alert" className="text-negative">{prices.recipes
          ? "Prices did not refresh. Showing the last loaded quotes."
          : "Prices did not load. Your plan is kept."}</p>}
        {prices.recipes && (valuation.cost === null || valuation.output === null) && <p className="text-negative">Some prices or recipe choices are unavailable, so their totals are left out rather than guessed.</p>}

        <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(24rem,34rem)]">
          <section aria-labelledby="plan-recipes" className="panel">
            <div className="panel-head">
              <h2 ref={recipesHeading} id="plan-recipes" tabIndex={-1} className="mr-auto scroll-mt-28">Recipes</h2>
              <Link href="/professions" className="button">Add recipes</Link>
            </div>
            <div className="scroll-area" role="region" aria-label="Planned recipes" tabIndex={0}>
              <table className="grid-table min-w-[680px]">
                <thead><tr><th scope="col">Recipe</th><th scope="col" className="max-[100rem]:hidden">Takes</th><th scope="col">Crafts</th><th scope="col" className="num">Makes</th><th scope="col" className="num">Materials</th><th scope="col" className="num">Sells for</th><th scope="col" className="num">Profit</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
                <tbody>{valuation.rows.map(({ entry, recipe, choice, cost, output, units, sold, profit }) => {
                  const key = planEntryKey(entry);
                  const name = recipe?.recipeName ?? `Recipe ${entry.recipeId}`;
                  const label = choice?.label ?? NORMAL_SCENARIOS.find((scenario) => scenario.scenarioKey === entry.scenarioKey)?.label ?? "Salvage input";
                  return <tr key={key} aria-label={`${name} (${label}) estimates`}>
                    <td className="fill min-w-48"><span className="flex items-center gap-2 py-1">
                      <ItemIcon icon={choice?.scenario.outputIcon} quality={choice?.scenario.outputItemQuality} fallback={recipe ? professionIcon(recipe.professionName) : undefined} size={28} />
                      <span className="min-w-0"><Link href={`/recipes/${entry.recipeId}?from=${encodeURIComponent("/craft-plan#plan-recipes")}`} className={`row-link block ${getItemQualityClass(choice?.scenario.outputItemQuality)}`}><ItemName>{name}</ItemName></Link>
                        <span className="block text-xs text-muted">{choice || !prices.recipes ? !FOREVER && <RankedText>{label}</RankedText> : "No longer available. Remove it or pick another scenario."}</span></span>
                    </span></td>
                    <td className="max-[100rem]:hidden">{choice && <Materials reagents={choice.scenario.cost.reagents} crafts={entry.crafts} />}</td>
                    <td><QuantityInput crafts={entry.crafts} label={`Crafts for ${name} (${label})`} onChange={(count) => craftPlan.update(key, count)} /></td>
                    <td className="num">{choice ? units.toLocaleString("en-GB") : "–"}
                      {choice && sold < units && <span className="block text-xs text-muted">{sold === 0 ? "for this plan" : `${(units - sold).toLocaleString("en-GB")} for this plan`}</span>}
                      {choice && <SellsLess scenario={choice.scenario} units={sold} />}</td>
                    <td className="num"><Amount value={cost} /></td><td className="num"><Amount value={output} /></td><td className="num font-medium"><Amount value={profit} signed /></td>
                    <td className="num"><button type="button" aria-label={`Remove ${name} (${label})`} className="inline-grid size-7 place-items-center rounded text-muted hover:text-negative pointer-coarse:size-11" onClick={() => remove(entry)}>
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m2 2 8 8m0-8-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg></button></td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="plan-shopping" className="panel">
            <div className="panel-head">
              <h2 id="plan-shopping" tabIndex={-1} className="mr-auto scroll-mt-28"><Hint title="Shopping list" tip="What the plan needs to buy. Enter what you already have to take it off the list. Prices are averages, since large amounts use up the cheapest listings first.">Shopping list</Hint></h2>
              {valuation.toBuy !== valuation.cost && prices.recipes && <span className="text-[13px]">To buy <strong className="font-semibold"><Amount value={valuation.toBuy} /></strong></span>}
              <button type="button" className="button" onClick={() => copyList(auctionatorText, "Copied. In the game, open Auctionator’s Shopping tab, choose Import and paste it.")} disabled={!prices.recipes || valuation.incompleteChoices > 0 || listed.length === 0}>Copy for Auctionator</button>
              <button type="button" className="button" onClick={() => copyList(shoppingText, "Shopping list copied.")} disabled={!prices.recipes || valuation.incompleteChoices > 0 || toBuy.length === 0}>Copy list</button>
            </div>
            {copy && (copy.text === shoppingText || copy.text === auctionatorText) && <div className="px-3 pt-2">
              <p role="status" className="text-accent">{copy.ok ? copy.done : "Your browser did not allow copying. Select the text below."}</p>
              {!copy.ok && <textarea aria-label="Shopping list text" readOnly value={copy.text} onFocus={(event) => event.target.select()} className="mt-2 min-h-48 w-full rounded border border-border bg-background p-3 text-sm" />}
            </div>}
            {prices.recipes && valuation.incompleteChoices > 0 && <p className="px-3 pt-2 text-negative">Incomplete list: {valuation.incompleteChoices} {valuation.incompleteChoices === 1 ? "recipe has" : "recipes have"} unknown materials. Remove or replace before copying.</p>}
            {prices.recipes ? <><div aria-hidden="true" className="flex items-center gap-2 px-3 pt-1.5 text-xs text-muted"><span className="min-w-12 text-right">Buy</span><span className="mr-auto">Material</span><span className="w-20 text-center max-sm:hidden">You have</span><span className="w-28 text-right">Cost</span></div>
              <ul aria-label="Combined reagents" className="pb-1">
              {valuation.materials.map((material) => <li key={material.itemId} className="link-row flex min-h-9 flex-wrap items-center gap-x-2 px-3 text-[13px] pointer-coarse:min-h-11">
                <span className={`min-w-12 flex-none text-right font-medium ${material.buy === 0 ? "text-muted" : ""}`}>{material.buy.toLocaleString("en-GB")}</span>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                <ItemIcon icon={material.icon} quality={material.itemQuality} />
                <WowheadLink about={["item", material.itemId]} href={`/items/${material.itemId}?from=${encodeURIComponent("/craft-plan#plan-shopping")}`} className={`row-link min-w-0 ${getItemQualityClass(material.itemQuality)}`}><ItemName>{material.itemName}</ItemName></WowheadLink>
                <Rank value={material.qualityRank} />{material.fromVendor && <span className="text-xs text-muted">Vendor</span>}</span>
                <OwnedInput material={material} owned={owned[material.itemId] ?? 0} />
                <span className="w-28 flex-none py-1 text-right">{material.buy === 0 ? <span className="text-muted">{material.made === material.quantity ? "Made" : "Nothing"}</span>
                  : material.buyPrice === null ? <span className="text-muted">{material.unitPrice === null ? "Not for sale" : "Too few listed"}</span>
                  : <><Money value={material.buyPrice} />{material.buy > 1 && <Each price={material.buyPrice / material.buy} />}</>}</span>
                <MakeInstead material={material} craftCost={prices.craftCosts[material.itemId]} planned={plan.entries} onCraft={craft} />
              </li>)}
            </ul></> : <Notice>Loading materials…</Notice>}
          </section>
        </div>
      </>}
  </div>;
}

function OwnedInput({ material, owned }: { material: PlanMaterial; owned: number }) {
  return <label className="flex flex-none items-center gap-2 max-sm:order-1 max-sm:w-full max-sm:pb-1.5 max-sm:pl-14"><span aria-hidden="true" className="text-xs text-muted sm:hidden">You have</span><input type="number" min={0} max={MAX_OWNED} step={1} inputMode="numeric" value={owned || ""} placeholder="0" aria-label={`${material.itemName}${material.qualityRank ? ` rank ${material.qualityRank}` : ""} you already have`} className="control h-7 w-20 flex-none px-2 text-right pointer-coarse:h-11"
    onChange={(event) => {
      const count = Math.min(MAX_OWNED, Math.max(0, Math.floor(Number(event.target.value)) || 0));
      ownedMaterials.set({ ...ownedMaterials.get(), [material.itemId]: count });
    }} /></label>;
}

/** Offers to craft a material when that costs clearly less than buying it. */
function MakeInstead({ material, craftCost, planned, onCraft }: { material: PlanMaterial; craftCost?: CraftCost; planned: CraftPlanEntry[]; onCraft(material: PlanMaterial, cost: CraftCost): void }) {
  if (!craftCost || material.buy === 0 || planned.some((entry) => entry.recipeId === craftCost.recipeId)) return null;
  if (material.buyPrice !== null && craftCost.unitCost > material.buyPrice / material.buy * WORTH_CRAFTING) return null;
  return <span className="flex w-full items-center gap-2 pb-1.5 pl-14 text-xs text-positive max-sm:order-2">Crafting it costs <Money value={craftCost.unitCost} /> each
    <button type="button" className="button min-h-6 px-2 text-xs pointer-coarse:min-h-11" aria-label={`Craft ${material.itemName} instead`} onClick={() => onCraft(material, craftCost)}>Craft it</button></span>;
}

function Amount({ value, signed = false }: { value: number | null; signed?: boolean }) {
  return value === null ? <span className="font-normal text-muted">Unknown</span> : <Money value={value} signed={signed} />;
}

function Total({ label, value, profit = false }: { label: ReactNode; value: number | null; profit?: boolean }) {
  return <div className="flex items-baseline gap-2"><dt className="text-xs text-muted">{label}</dt><dd className="text-base font-semibold"><Amount value={value} signed={profit} /></dd></div>;
}

function QuantityInput({ crafts, label, onChange }: { crafts: number; label: string; onChange(value: number): void }) {
  const errorId = useId();
  const [draft, setDraft] = useState({ count: crafts, value: String(crafts) });
  const value = draft.count === crafts ? draft.value : String(crafts);
  const valid = validCraftCount(Number(value));
  return <span className="inline-flex items-center gap-2">
    <input type="number" min={1} max={MAX_CRAFTS} step={1} value={value} aria-label={label} aria-invalid={!valid} aria-describedby={!valid ? errorId : undefined}
      onChange={(event) => {
        const next = event.target.value;
        const count = Number(next);
        const accepted = validCraftCount(count);
        setDraft({ count: accepted ? count : crafts, value: next });
        if (accepted) onChange(count);
      }} className="control w-20" />
    {!valid && <span id={errorId} className="text-xs text-negative">1 to 10,000</span>}
  </span>;
}
