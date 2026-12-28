"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Each } from "@/components/Crafting";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import { Rank, RankedText } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Materials from "@/components/Materials";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import { FOREVER } from "@/lib/game";
import { craftPlan, planEntryKey, useCraftPlan, validCraftCount, MAX_CRAFTS, type CraftPlanEntry } from "@/lib/craft-plan";
import { usePlanPrices, valueCraftPlan } from "@/features/craft-plan";
import WowheadLink from "@/app/WowheadLink";
import { professionIcon } from "@/lib/game-icons";
import { getItemQualityClass } from "@/lib/item-quality";
import { NORMAL_SCENARIOS } from "@/lib/recipe-scenario-projection";

export default function CraftPlanClient() {
  const plan = useCraftPlan();
  const prices = usePlanPrices(plan.entries);
  const valuation = valueCraftPlan(plan.entries, prices.recipes ?? []);
  const [removed, setRemoved] = useState<CraftPlanEntry | null>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const recipesHeading = useRef<HTMLHeadingElement>(null);
  const previousRemoval = useRef<CraftPlanEntry | null>(null);
  const [actionError, setActionError] = useState("");
  const [copy, setCopy] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (removed) undoButton.current?.focus();
    else if (previousRemoval.current) recipesHeading.current?.focus();
    previousRemoval.current = removed;
  }, [removed]);
  const realmName = prices.realm.options.find((option) => option.id === prices.realm.selectedId)?.label;
  const shoppingText = [
    "Copper craft plan, shopping list",
    `${FOREVER ? "Auction house" : "Realm"}: ${realmName ?? "not selected"}`,
    ...valuation.materials.map((material) => `${material.quantity} × ${material.itemName}${material.qualityRank ? ` R${material.qualityRank}` : ""} (item ${material.itemId})${material.fromVendor ? ", from a vendor" : ""}`),
  ].join("\n");

  async function copyList() {
    try { await navigator.clipboard.writeText(shoppingText); setCopy({ text: shoppingText, ok: true }); }
    catch { setCopy({ text: shoppingText, ok: false }); }
  }

  function remove(entry: CraftPlanEntry) {
    craftPlan.remove(planEntryKey(entry));
    setRemoved(entry);
    setActionError("");
  }

  const totals = prices.recipes ? valuation : { cost: null, output: null, profit: null };
  return <div className="grid gap-3">
    <header className="panel flex flex-wrap items-center gap-x-6 gap-y-1 px-2.5 py-1">
      <h1 className="font-title text-lg leading-none">Craft plan</h1>
      {plan.entries.length > 0 && <>
        <dl aria-label="Plan totals" className="mr-auto flex flex-wrap gap-x-6 gap-y-1">
          <Total label="Materials" value={totals.cost} />
          <Total label="Sells for" value={totals.output} />
          <Total label={<Hint title="Profit" tip={`After materials and the 5% auction cut, at the lowest current listings.${FOREVER ? "" : " Bonus crafts and concentration are not counted."}`}>Profit</Hint>} value={totals.profit} profit />
        </dl>
        <button type="button" className="button" onClick={prices.refresh} disabled={prices.loading || prices.realm.status === "selection-required"}
          title={prices.loadedAt ? `Prices loaded at ${prices.loadedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : undefined}>
          {prices.loading ? "Loading prices…" : prices.failed ? "Retry prices" : "Refresh prices"}
        </button>
      </>}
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
                <tbody>{valuation.rows.map(({ entry, recipe, choice, cost, output, profit }) => {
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
                    <td className="num">{choice ? (entry.crafts * choice.scenario.outputQuantity).toLocaleString("en-GB") : "–"}</td>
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
              <h2 id="plan-shopping" tabIndex={-1} className="mr-auto scroll-mt-28"><Hint title="Shopping list" tip="Every material the plan needs, before what you already own. Large amounts can cost more than the lowest listing.">Shopping list</Hint></h2>
              <button type="button" className="button" onClick={copyList} disabled={!prices.recipes || valuation.incompleteChoices > 0 || valuation.materials.length === 0}>Copy list</button>
            </div>
            {copy?.text === shoppingText && <div className="px-3 pt-2">
              <p role="status" className="text-accent">{copy.ok ? "Shopping list copied." : "Your browser did not allow copying. Select the text below."}</p>
              {!copy.ok && <textarea aria-label="Shopping list text" readOnly value={shoppingText} onFocus={(event) => event.target.select()} className="mt-2 min-h-48 w-full rounded border border-border bg-background p-3 text-sm" />}
            </div>}
            {prices.recipes && valuation.incompleteChoices > 0 && <p className="px-3 pt-2 text-negative">Incomplete list: {valuation.incompleteChoices} {valuation.incompleteChoices === 1 ? "recipe has" : "recipes have"} unknown materials. Remove or replace before copying.</p>}
            {prices.recipes ? <ul aria-label="Combined reagents" className="py-1">
              {valuation.materials.map((material) => <li key={material.itemId} className="link-row flex min-h-8 items-center gap-2 px-3 text-[13px] pointer-coarse:min-h-11">
                <span className="min-w-12 flex-none text-right font-medium">{material.quantity.toLocaleString("en-GB")}</span>
                <ItemIcon icon={material.icon} quality={material.itemQuality} />
                <WowheadLink about={["item", material.itemId]} href={`/items/${material.itemId}?from=${encodeURIComponent("/craft-plan#plan-shopping")}`} className={`row-link min-w-0 ${getItemQualityClass(material.itemQuality)}`}><ItemName>{material.itemName}</ItemName></WowheadLink>
                <Rank value={material.qualityRank} />{material.fromVendor && <span className="text-xs text-muted">Vendor</span>}
                <span className="ml-auto flex-none py-1 pl-3 text-right">{material.totalPrice === null ? <span className="text-muted">Not for sale</span> : <><Money value={material.totalPrice} />{material.quantity > 1 && <Each price={material.unitPrice} />}</>}</span>
              </li>)}
            </ul> : <Notice>Loading materials…</Notice>}
          </section>
        </div>
      </>}
  </div>;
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
