"use client";

import NotFound from "@/app/not-found";
import { useCraft } from "@/components/Crafting";
import ItemView from "@/components/ItemView";
import { fetchItem, fetchItemInsights } from "@/lib/api";
import { marketRegion, recipeWowhead } from "@/lib/game";
import { professionIcon } from "@/lib/game-icons";
import { updateHistoryQuery, useHistoryRange, useLinkedHistoryRealm } from "@/lib/history-view";
import { useSelectedRealm } from "@/lib/selected-realm";
import type { HistoryRange } from "@/lib/time-ranges";
import { useApi } from "@/lib/use-api";

interface Props {
  recipeId: number;
  returnTo?: string;
}

export default function RecipeDetailClient(props: Props) {
  const linked = useLinkedHistoryRealm(true);
  const { range } = useHistoryRange(true);
  if (linked.pending) return <p role="status" className="text-muted">Loading the linked realm…</p>;
  if (linked.invalid) return <div className="text-muted"><p>The realm in this link is unavailable. Pick a realm at the top to continue.</p>
    {linked.realm.status === "ready" && <button type="button" onClick={() => updateHistoryQuery({ realm: null })} className="button mt-3">Use selected realm</button>}
  </div>;
  return <RecipeDetail {...props} range={range} />;
}

/** The item a recipe makes, with that recipe on show. */
function RecipeDetail({ recipeId, returnTo, range }: Props & { range: HistoryRange }) {
  const realm = useSelectedRealm();
  const craft = useCraft(recipeId, range);
  const { valuation: { status, recipe, retry }, way } = craft;
  const outputId = way?.scenario.outputItemId ?? null;
  const output = useApi(outputId === null ? null : String(outputId), () => fetchItem(outputId!));
  const market = useApi(outputId === null ? null : `${marketRegion()}:${outputId}`, () => fetchItemInsights(outputId!));

  if (status === "not-found") return <NotFound />;
  if (status === "loading") return <p className="text-muted" role="status">Loading recipe prices…</p>;
  if (status === "selection-required") return <p className="text-muted">Pick your realm at the top to value this recipe.</p>;
  if (!recipe) return <div role="alert"><p className="text-muted">Recipe prices did not load.</p><button type="button" onClick={retry} className="button mt-3">Retry recipe</button></div>;

  const professionPath = `/professions/${recipe.professionId}`;
  const fromPlan = returnTo === "/craft-plan" || returnTo === "/craft-plan#plan-recipes";
  const backHref = returnTo && (fromPlan || returnTo.split("?")[0] === professionPath) ? returnTo : professionPath;
  const realmQuery: Record<string, string> = realm.status === "ready" ? { realm: String(realm.selectedId) } : {};
  const recipeQuery = new URLSearchParams({ range, from: backHref, ...realmQuery });
  const itemQuery = new URLSearchParams({ ...realmQuery, from: `/recipes/${recipe.recipeId}?${recipeQuery}` });
  const product = way?.scenario.outputIcon ? way.scenario : recipe.scenarios.findLast((scenario) => scenario.outputIcon) ?? way?.scenario;
  // The answer for another rank stays around while the next one loads.
  const current = <T,>({ data, loading, failed }: { data: T | null; loading: boolean; failed: boolean }) => loading || failed || outputId === null ? null : data;
  return <ItemView item={current(output)} insights={current(market)} craft={craft} range={range} itemLinkQuery={itemQuery.toString()}
    name={recipe.recipeName} icon={product?.outputIcon} quality={product?.outputItemQuality} fallback={professionIcon(recipe.professionName)}
    wowhead={recipeWowhead(recipe.recipeId, product?.outputItemId)} back={{ href: backHref, label: fromPlan ? "Craft plan" : recipe.professionName }} />;
}
