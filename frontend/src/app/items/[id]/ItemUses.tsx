import ItemIcon from "@/components/ItemIcon";
import ItemName from "@/components/ItemName";
import Panel from "@/components/Panel";
import WowheadLink from "@/app/WowheadLink";
import type { ItemInsights, RecipeLink } from "@/lib/api";
import { professionIcon, professionShortName } from "@/lib/game-icons";
import { getItemQualityClass } from "@/lib/item-quality";

export default function ItemUses({ insights, className = "" }: { insights: ItemInsights; className?: string }) {
  if (insights.craftedBy.length + insights.usedIn.length === 0) return null;
  return <aside className={`grid content-start gap-3 ${className}`}>
    {insights.craftedBy.length > 0 && <Panel title="Crafted by"><Recipes recipes={insights.craftedBy} /></Panel>}
    {insights.usedIn.length > 0 && <Panel title={`Used in ${insights.usedIn.length} ${insights.usedIn.length === 1 ? "recipe" : "recipes"}`}><Recipes recipes={insights.usedIn} /></Panel>}
  </aside>;
}

function Recipes({ recipes }: { recipes: RecipeLink[] }) {
  return <ul className="scroll-area max-h-[560px] py-1 xl:max-h-[max(20rem,calc(100dvh-13rem))]">
    {recipes.map((recipe) => <li key={recipe.recipeId} className="link-row flex min-h-8 items-center gap-2 px-2.5 text-[13px] pointer-coarse:min-h-11">
      <ItemIcon icon={recipe.icon} quality={recipe.itemQuality} size={20} fallback={professionIcon(recipe.professionName)} />
      <WowheadLink href={`/recipes/${recipe.recipeId}`} type="spell" id={recipe.recipeId} className={`row-link min-w-0 ${getItemQualityClass(recipe.itemQuality)}`}><ItemName>{recipe.recipeName}</ItemName></WowheadLink>
      <span className="ml-auto flex-none text-xs text-muted">{professionShortName(recipe.professionName)}</span>
    </li>)}
  </ul>;
}
