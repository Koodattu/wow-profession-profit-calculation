/**
 * Bundles WoW Forever's recipes from Blizzard's API, so startup never depends on it.
 *
 * Run with:
 *   GAME=forever bun run update-forever-professions
 */

import { rename, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { DEFAULT_REGION } from "../config/regions";
import { game } from "../config/game";
import { blizzardClient } from "../services/blizzard";
import { parseProfessionCatalog, type ReagentEntry, type RecipeEntry } from "../services/game-data-import";
import { catalogItem } from "../services/item-catalog";

if (game.id !== "forever") throw new Error("Run with GAME=forever");

interface Named { id: number; name: string }
interface Recipe extends Named {
  crafted_item?: Named;
  crafted_quantity?: { value?: number; minimum?: number; maximum?: number };
  reagents?: { reagent: Named; quantity: number }[];
}

const MINIMUM_RECIPES = 2_000;
const CONCURRENCY = 10;
const get = <T>(endpoint: string) => blizzardClient.get<T>(DEFAULT_REGION, `/data/wow/${endpoint}`, "static");

const queue: { id: number; professionId: number; professionName: string; categoryId: number; categoryName: string }[] = [];
const { professions } = await get<{ professions: Named[] }>("profession/index");
for (const { id: professionId, name: professionName } of professions) {
  // Blizzard's own label for things players never see.
  if (professionName.includes("[DNT]")) continue;
  const { skill_tiers = [] } = await get<{ skill_tiers?: Named[] }>(`profession/${professionId}`);
  let position = 0;
  for (const tier of skill_tiers) {
    const { categories = [] } = await get<{ categories?: { name: string; recipes?: Named[] }[] }>(`profession/${professionId}/skill-tier/${tier.id}`);
    for (const category of categories) {
      // Categories have no ID of their own.
      const categoryId = professionId * 100 + position++;
      // Leftovers of another game mode. Nobody can learn them here.
      if (category.name === "SEASON OF DISCOVERY") continue;
      for (const { id } of category.recipes ?? []) queue.push({ id, professionId, professionName, categoryId, categoryName: category.name });
    }
  }
}

const recipes: RecipeEntry[] = [];
const items = new Map<number, ReagentEntry>();
function addItem({ id, name }: Named, type: "reagent" | "craftedOutput", profession: string) {
  const entry = items.get(id) ?? { itemID: id, itemName: name, entryTypes: [], professionNames: [], itemQuality: catalogItem(id)?.quality || null, qualityRank: null };
  if (!entry.entryTypes.includes(type)) entry.entryTypes.push(type);
  if (!entry.professionNames.includes(profession)) entry.professionNames.push(profession);
  items.set(id, entry);
}

let next = 0;
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (next < queue.length) {
    const { id, professionId, professionName, categoryId, categoryName } = queue[next++]!;
    const recipe = await get<Recipe>(`recipe/${id}`);
    const { value, minimum = value ?? 1, maximum = value ?? 1 } = recipe.crafted_quantity ?? {};
    // The game client lists a few materials with an amount of zero. The craft does not use them.
    const reagents = recipe.reagents?.filter(({ quantity }) => quantity > 0) ?? [];
    if (!reagents.length || recipe.name.includes("[DNT]")) continue;
    if (recipe.crafted_item) addItem(recipe.crafted_item, "craftedOutput", professionName);
    for (const { reagent } of reagents) addItem(reagent, "reagent", professionName);
    recipes.push({
      recipeID: id, recipeName: recipe.name, professionSkillLineID: professionId, professionName,
      recipeCategoryID: categoryId, categoryName, topCategoryID: null, topCategoryName: null,
      outputItemID: recipe.crafted_item?.id ?? null, outputQuantityMin: Math.max(1, minimum), outputQuantityMax: Math.max(1, minimum, maximum),
      qualityIDs: [], outputQualities: [], affectedByMulticraft: false, affectedByResourcefulness: false, affectedByIngenuity: false, salvageTargets: [],
      reagents: reagents.map(({ reagent, quantity }, index) => ({
        slotIndex: index + 1, slotText: "", quantity, required: true, reagentType: 1,
        options: [{ optionIndex: 1, reagentItemID: reagent.id, reagentName: reagent.name }],
      })),
    });
  }
}));
if (recipes.length < MINIMUM_RECIPES) throw new Error(`Incomplete recipes: ${recipes.length}`);

recipes.sort((a, b) => a.recipeID - b.recipeID);
const catalog = { reagents: [...items.values()].sort((a, b) => a.itemID! - b.itemID!), recipes };
parseProfessionCatalog(catalog.reagents, catalog.recipes);
const target = new URL("../data/forever-professions.json.gz", import.meta.url);
const temporary = new URL("../data/forever-professions.json.gz.tmp", import.meta.url);
await writeFile(temporary, gzipSync(JSON.stringify(catalog), { level: 9 }));
await rename(temporary, target);
console.log(`Bundled ${recipes.length} recipes and ${items.size} items`);
