"use client";

import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import Panel from "@/components/Panel";
import WowheadLink from "@/app/WowheadLink";
import { fetchMaterialUses, netProfit, type ItemInsights, type MaterialUse, type RecipeLink } from "@/lib/api";
import { marketRegion, recipeWowhead } from "@/lib/game";
import { professionIcon, professionShortName } from "@/lib/game-icons";
import { getItemQualityClass } from "@/lib/item-quality";
import { useSelectedRealm } from "@/lib/selected-realm";
import { useApi } from "@/lib/use-api";

export default function ItemUses({ itemId, insights }: { itemId: number; insights: ItemInsights }) {
  return <>
    {insights.craftedBy.length > 0 && <Panel title="Crafted by"><Recipes recipes={insights.craftedBy} /></Panel>}
    {insights.usedIn.length > 0 && <UsedIn itemId={itemId} insights={insights} />}
  </>;
}

/** What a material can become, best first, beside what it brings when it is just sold. */
function UsedIn({ itemId, insights }: { itemId: number; insights: ItemInsights }) {
  const { usedIn, stats } = insights;
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const { data } = useApi(realmId === null ? null : `${marketRegion()}:${realmId}:${itemId}`, () => fetchMaterialUses(itemId, realmId!));
  const uses = new Map(data?.map((use) => [use.recipeId, use]));
  const rank = (recipe: RecipeLink) => uses.get(recipe.recipeId)?.worth ?? -Infinity;
  const recipes = uses.size ? usedIn.toSorted((a, b) => rank(b) - rank(a)) : usedIn;
  const sold = netProfit(stats?.price, 0);
  return <Panel title={`Used in ${usedIn.length} ${usedIn.length === 1 ? "recipe" : "recipes"}`}
    actions={uses.size > 0 && <span className="text-xs text-muted"><Hint title="Worth each" tip="What one unit brings when it is crafted into this and sold, after the other materials and the 5% auction cut.">Worth each</Hint></span>}>
    {uses.size > 0 && sold !== null && <p className="flex min-h-9 items-center justify-between gap-2 border-b border-border px-2.5 text-[13px]"><span>Just sell it</span><Money value={sold} className="font-semibold" /></p>}
    <Recipes recipes={recipes} uses={uses.size > 0 ? uses : undefined} sold={sold} />
  </Panel>;
}

function Recipes({ recipes, uses, sold = null }: { recipes: RecipeLink[]; uses?: Map<number, MaterialUse>; sold?: number | null }) {
  return <ul className="scroll-area grid max-h-[36rem] min-[100rem]:max-h-none grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-2 py-1">
    {recipes.map((recipe) => {
      const use = uses?.get(recipe.recipeId);
      return <li key={recipe.recipeId} className="link-row flex min-h-8 items-center gap-2 px-2.5 text-[13px] pointer-coarse:min-h-11">
        <ItemIcon icon={recipe.icon} quality={recipe.itemQuality} size={20} fallback={professionIcon(recipe.professionName)} />
        <WowheadLink href={`/recipes/${recipe.recipeId}`} about={recipeWowhead(recipe.recipeId, recipe.outputItemId)} className={`row-link min-w-0 ${getItemQualityClass(recipe.itemQuality)}`}><ItemName>{recipe.recipeName}</ItemName></WowheadLink>
        {uses ? <span className="ml-auto flex-none">{use ? <Money value={use.worth} className={sold !== null && use.worth > sold ? "text-positive" : "text-muted"} /> : <span className="text-muted">–</span>}</span>
          : <span className="ml-auto flex-none text-xs text-muted">{professionShortName(recipe.professionName)}</span>}
      </li>;
    })}
  </ul>;
}
