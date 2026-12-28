/**
 * Bundles what the game client knows about recipes and Blizzard's API does not answer.
 *
 * Run with:
 *   bun run update-recipe-details                What concentration costs on retail recipes
 *   GAME=forever bun run update-recipe-details   Skill, cooldown and source of Forever recipes
 */

import { rename, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { game } from "../config/game";
import type { ForeverRecipeDetails, RetailRecipeDetails } from "../services/recipe-details";

type Row = Record<string, string>;

async function read(path: string): Promise<string> {
  const response = await fetch(`https://wago.tools/${path}`, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`Client data download failed: ${response.status} (${path})`);
  return response.text();
}

/** Quoted fields may hold commas and line breaks. */
function parseCsv(text: string): Row[] {
  const rows: string[][] = [[]];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") { rows.at(-1)!.push(field); field = ""; }
    else if (char === "\n") { rows.at(-1)!.push(field); field = ""; rows.push([]); }
    else if (char !== "\r") field += char;
  }
  if (field || rows.at(-1)!.length) rows.at(-1)!.push(field);
  const [header, ...body] = rows;
  return body.filter((row) => row.length === header!.length).map((row) => Object.fromEntries(row.map((value, i) => [header![i]!, value])));
}

const builds: Record<string, { version: string }[]> = JSON.parse(await read("api/builds"));
const build = builds[game.id === "forever" ? "wowf" : "wow"]![0]!.version;
const table = async (name: string) => parseCsv(await read(`db2/${name}/csv?build=${build}`));

const byKey = (rows: Row[], key: string) => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(row[key]!, [...groups.get(row[key]!) ?? [], row]);
  return groups;
};

async function save(name: string, data: unknown) {
  const target = new URL(`../data/${name}`, import.meta.url);
  const temporary = new URL(`../data/${name}.tmp`, import.meta.url);
  await writeFile(temporary, gzipSync(JSON.stringify(data), { level: 9 }));
  await rename(temporary, target);
}

async function retail() {
  const source: { recipeID: number; craftingDataID: number | null; qualityIDs: number[] }[] =
    await Bun.file(new URL("../../../game-data-parsed/midnight_recipes_simplified.json", import.meta.url)).json();
  const [crafting, difficulties, points] = await Promise.all([table("CraftingData"), table("CraftingDifficulty"), table("CurvePoint")]);
  const craftingById = new Map(crafting.map((row) => [row.ID!, row]));
  const difficultyById = new Map(difficulties.map((row) => [row.ID!, row]));
  const curves = byKey(points, "CurveID");
  const curve = (id: string) => (curves.get(id) ?? []).map((row): [number, number] => [Number(row.Pos_0), Number(row.Pos_1)]).sort((a, b) => a[0] - b[0]);
  const details: RetailRecipeDetails = { build, curves: {}, recipes: {} };
  for (const recipe of source) {
    const data = craftingById.get(String(recipe.craftingDataID));
    const difficulty = data && difficultyById.get(data.CraftingDifficultyID!);
    // Concentration lifts a craft from the first of two ranks to the second. Gear with five ranks is not sold by rank.
    if (!difficulty || recipe.qualityIDs.length !== 2 || !Number(data.CraftingDifficulty)) continue;
    const curveId = difficulty.ConcentrationSkillCurveID!;
    const amounts = curve(difficulty.ConcentrationDifficultyCurveID!);
    // The amount does not depend on the recipe's difficulty in this expansion.
    if (!amounts.length || new Set(amounts.map(([, amount]) => amount)).size !== 1) throw new Error(`Unexpected concentration curve for recipe ${recipe.recipeID}`);
    details.curves[curveId] ??= curve(curveId);
    details.recipes[recipe.recipeID] = [Number(data.CraftingDifficulty), amounts[0]![1], Number(curveId)];
  }
  const count = Object.keys(details.recipes).length;
  if (count < 150) throw new Error(`Incomplete recipes: ${count}`);
  await save("recipe-details.json.gz", details);
  console.log(`Bundled concentration costs of ${count} recipes from build ${build}`);
}

async function forever() {
  const LEARN_SPELL = "36";
  const NO_DISENCHANT = 0x8000;
  const HOUR_MS = 3_600_000;
  const bundle = async (name: string) => JSON.parse(gunzipSync(await Bun.file(new URL(`../data/${name}`, import.meta.url)).arrayBuffer()).toString());
  const { recipes }: { recipes: { recipeID: number }[] } = await bundle("forever-professions.json.gz");
  const catalog: { items: Record<string, number[]> } = await bundle("forever-item-catalog.json.gz");
  const [abilities, cooldowns, effects, itemEffects, itemLinks, sparse] = await Promise.all(
    ["SkillLineAbility", "SpellCooldowns", "SpellEffect", "ItemEffect", "ItemXItemEffect", "ItemSparse"].map(table));
  const abilityById = new Map(abilities!.map((row) => [row.ID!, row]));
  const cooldownBySpell = new Map(cooldowns!.map((row) => [row.SpellID!, Math.max(Number(row.CategoryRecoveryTime), Number(row.RecoveryTime))]));
  const teachers = byKey(effects!.filter((row) => row.Effect === LEARN_SPELL), "EffectTriggerSpell");
  const effectById = new Map(itemEffects!.map((row) => [row.ID!, row]));
  const itemsBySpell = new Map<string, string[]>();
  for (const { ItemEffectID, ItemID } of itemLinks!) {
    const spell = effectById.get(ItemEffectID!)?.SpellID;
    if (spell) itemsBySpell.set(spell, [...itemsBySpell.get(spell) ?? [], ItemID!]);
  }
  const itemById = new Map(sparse!.map((row) => [row.ID!, row]));
  const RECIPE_CLASS = 9;
  const details: ForeverRecipeDetails = {
    build, recipes: {},
    noDisenchant: sparse!.filter((row) => Number(row.Flags_0) & NO_DISENCHANT && catalog.items[row.ID!]).map((row) => Number(row.ID)),
  };
  for (const { recipeID } of recipes) {
    const ability = abilityById.get(String(recipeID));
    if (!ability) continue;
    const spells = [ability.Spell!, ...(teachers.get(ability.Spell!) ?? []).map((row) => row.SpellID!)];
    const teacher = [...new Set(spells.flatMap((spell) => itemsBySpell.get(spell) ?? []))]
      .filter((id) => catalog.items[id]?.[2] === RECIPE_CLASS && !/deprecated/i.test(itemById.get(id)?.Display_lang ?? "")).sort((a, b) => Number(a) - Number(b))[0];
    const hours = (cooldownBySpell.get(ability.Spell!) ?? 0) / HOUR_MS;
    details.recipes[recipeID] = [
      Number(ability.TrivialSkillLineRankLow), Number(ability.TrivialSkillLineRankHigh),
      // Shorter waits do not limit how much somebody makes.
      hours >= 1 ? Math.ceil(hours) : 0,
      teacher ? Number(teacher) : 0, teacher ? Number(itemById.get(teacher)?.RequiredSkillRank ?? 0) : 0,
    ];
  }
  const count = Object.keys(details.recipes).length;
  if (count < recipes.length * 0.95) throw new Error(`Incomplete recipes: ${count}`);
  await save("forever-recipe-details.json.gz", details);
  console.log(`Bundled details of ${count} recipes and ${details.noDisenchant.length} items that cannot be disenchanted from build ${build}`);
}

await (game.id === "forever" ? forever() : retail());
