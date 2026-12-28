import ItemIcon from "@/components/ItemIcon";
import ItemName from "@/components/ItemName";
import Panel from "@/components/Panel";
import WowheadLink from "@/app/WowheadLink";
import type { ItemInsights, RecipeLink } from "@/lib/api";
import { recipeWowhead } from "@/lib/game";
import { professionIcon, professionShortName } from "@/lib/game-icons";
import { getItemQualityClass } from "@/lib/item-quality";

export default function ItemUses({ insights }: { insights: ItemInsights }) {
  return <>
    {insights.craftedBy.length > 0 && <Panel title="Crafted by"><Recipes recipes={insights.craftedBy} /></Panel>}
    {insights.usedIn.length > 0 && <Panel title={`Used in ${insights.usedIn.length} ${insights.usedIn.length === 1 ? "recipe" : "recipes"}`}><Recipes recipes={insights.usedIn} /></Panel>}
  </>;
}

function Recipes({ recipes }: { recipes: RecipeLink[] }) {
  return <ul className="scroll-area grid max-h-[36rem] min-[100rem]:max-h-none grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-2 py-1">
    {recipes.map((recipe) => <li key={recipe.recipeId} className="link-row flex min-h-8 items-center gap-2 px-2.5 text-[13px] pointer-coarse:min-h-11">
      <ItemIcon icon={recipe.icon} quality={recipe.itemQuality} size={20} fallback={professionIcon(recipe.professionName)} />
      <WowheadLink href={`/recipes/${recipe.recipeId}`} about={recipeWowhead(recipe.recipeId, recipe.outputItemId)} className={`row-link min-w-0 ${getItemQualityClass(recipe.itemQuality)}`}><ItemName>{recipe.recipeName}</ItemName></WowheadLink>
      <span className="ml-auto flex-none text-xs text-muted">{professionShortName(recipe.professionName)}</span>
    </li>)}
  </ul>;
}
