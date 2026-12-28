import "./support/local-env";
import { afterAll, expect, spyOn, test } from "bun:test";

// The game is read when modules load, so everything below is imported after this line.
process.env.GAME = "forever";
const { default: app } = await import("../src/app");
const { sql } = await import("../src/db");
const { ACTIVE_REGIONS } = await import("../src/config/regions");
const { blizzardClient } = await import("../src/services/blizzard");
const { blizzardAuctionSource } = await import("../src/services/blizzard-auction-source");
const { normalizeRealmVariant } = await import("../src/services/auction-aggregation");
const { readBundledProfessionCatalog } = await import("../src/services/game-data-import");
const { catalogMetadata, foreverGear, vendorBuyPrice } = await import("../src/services/item-catalog");
const { disenchantResults } = await import("../src/services/disenchanting");
const { trainingOf } = await import("../src/services/recipe-details");
const { syncConnectedRealms } = await import("../src/services/realm-sync");

const RECIPE = 1_900_091_001;
const CRYSTAL_VIAL = 8_925;
const VIAL_PRICE = 2_138;

afterAll(async () => {
  await sql`DELETE FROM commodity_latest WHERE region_id = 'eu-111'`;
  await sql`DELETE FROM recipe_reagent_slot_options WHERE slot_id IN (SELECT id FROM recipe_reagent_slots WHERE recipe_id = ${RECIPE})`;
  await sql`DELETE FROM recipe_reagent_slots WHERE recipe_id = ${RECIPE}`;
  await sql`DELETE FROM recipes WHERE id = ${RECIPE}`;
  await sql`DELETE FROM realms WHERE region_id = 'eu-111'`;
  await sql`DELETE FROM connected_realms WHERE region_id = 'eu-111'`;
  await sql`DELETE FROM regions WHERE id = 'eu-111'`;
  await sql.end();
});

test("each house reads its own items and commodities", async () => {
  expect(ACTIVE_REGIONS).toEqual(["eu-111", "eu-114", "eu-110", "eu-113"]);
  const get = spyOn(blizzardClient, "get").mockResolvedValue({ auctions: [] });
  const getDated = spyOn(blizzardClient, "getDated").mockResolvedValue({ data: { auctions: [] }, changedAt: null });
  await blizzardAuctionSource.fetchRealmAuctions("eu-113", 113);
  await blizzardAuctionSource.fetchCommodityAuctions("eu-114");
  expect(get.mock.calls).toEqual([["eu-113", "/data/wow/ruleset/1/auctions/113", "dynamic"]]);
  expect(getDated.mock.calls).toEqual([["eu-114", "/data/wow/ruleset/2/auctions/114/commodities", "dynamic"]]);
  get.mockRestore();
  getDated.mockRestore();
});

test("retail's market is unknown here", async () => {
  for (const path of ["/api/market/overview?region=eu", "/api/realms?region=eu", "/api/crafting/best?region=eu&connectedRealmId=111"]) {
    expect((await app.request(path)).status, path).toBe(400);
  }
});

test("where an item dropped does not make it another version, its suffix does", () => {
  const whale = normalizeRealmVariant({ context: 1, bonus_lists: [12719], modifiers: [{ type: 28, value: 5253 }] });
  expect(whale.key).toBe(normalizeRealmVariant({ bonus_lists: [12719] }).key);
  expect(whale.key).not.toBe(normalizeRealmVariant({ bonus_lists: [12729] }).key);
  expect(foreverGear(14_333, whale.bonusLists)).toEqual({ itemLevel: 63, suffix: "of the Whale" });
});

test("the bundled data describes items and recipes without asking Blizzard", async () => {
  expect(catalogMetadata(14_333)).toEqual({ name: "Eternal Gloves", itemQuality: 2, itemClass: "Armor", itemSubclass: "Cloth", inventoryType: "Hands" });
  expect(vendorBuyPrice(CRYSTAL_VIAL)).toBe(VIAL_PRICE);
  const { recipeEntries: recipes } = await readBundledProfessionCatalog();
  const mongoose = recipes.find((recipe) => recipe.outputItemID === 13_452)!;
  expect(mongoose.professionName).toBe("Alchemy");
  expect(mongoose.reagents.map(({ quantity, options }) => [options[0]!.reagentName, quantity])).toEqual([["Mountain Silversage", 2], ["Plaguebloom", 2], ["Crystal Vial", 1]]);
  expect(recipes.some((recipe) => recipe.categoryName === "SEASON OF DISCOVERY")).toBe(false);
});

test("gear disenchants by its level, rarity and kind", () => {
  // Eternal Gloves: green cloth of item level 63.
  expect(disenchantResults(14_333)).toEqual([
    { itemId: 16_204, chance: 0.75, quantity: 3.5 }, { itemId: 16_203, chance: 0.2, quantity: 2.5 }, { itemId: 14_344, chance: 0.05, quantity: 1 },
  ]);
  expect(disenchantResults(CRYSTAL_VIAL)).toBeNull();
});

test("recipes know their skill range, wait and pattern", async () => {
  const { recipeEntries: recipes } = await readBundledProfessionCatalog();
  const named = (name: string) => trainingOf(recipes.find((recipe) => recipe.recipeName === name)!.recipeID);
  expect(named("Arcane Elixir")).toEqual({ yellowAt: 250, greyAt: 290, cooldownHours: 0, taughtBy: null });
  expect(named("Mooncloth")?.cooldownHours).toBe(95);
  expect(catalogMetadata(named("Westfall Stew")!.taughtBy!.itemId)?.name).toBe("Recipe: Westfall Stew");
});

test("one item is compared across all houses", async () => {
  const response = await app.request(`/api/items/${CRYSTAL_VIAL}/houses`);
  expect(await response.json()).toMatchObject(["Alliance, Normal", "Horde, Normal", "Alliance, PvP", "Horde, PvP"].map((name) => ({ name, price: null, quantity: 0 })));
});

test("a material costs the vendor's price unless the auction house is cheaper", async () => {
  await syncConnectedRealms("eu-111");
  await sql`INSERT INTO items (id, name) VALUES (${CRYSTAL_VIAL}, 'Crystal Vial') ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO recipes (id, name, profession_id, quality_tier_type) VALUES (${RECIPE}, 'Vendor fixture', 2906, 'none')`;
  await sql`INSERT INTO recipe_reagent_slots (recipe_id, slot_index, reagent_type, quantity, required) VALUES (${RECIPE}, 1, 1, 3, true)`;
  await sql`INSERT INTO recipe_reagent_slot_options (slot_id, option_index, item_id, reagent_name)
    SELECT id, 1, ${CRYSTAL_VIAL}, 'Crystal Vial' FROM recipe_reagent_slots WHERE recipe_id = ${RECIPE}`;
  const reagent = async () => {
    const response = await app.request(`/api/crafting/recipes/${RECIPE}?region=eu-111&connectedRealmId=111`);
    return (await response.json() as { scenarios: { cost: { totalCost: number; reagents: { unitPrice: number; fromVendor?: boolean }[] } }[] }).scenarios[0]!.cost;
  };
  expect(await reagent()).toMatchObject({ totalCost: 3 * VIAL_PRICE, reagents: [{ unitPrice: VIAL_PRICE, fromVendor: true }] });
  await sql`INSERT INTO commodity_latest
    (region_id, item_id, sync_run_id, observed_at, min_price, avg_price, median_price, max_price, total_quantity, num_auctions, price_p10, price_p25)
    VALUES ('eu-111', ${CRYSTAL_VIAL}, 1, now(), 400, 400, 400, 400, 10, 1, 400, 400)`;
  const listed = await reagent();
  expect(listed.totalCost).toBe(1_200);
  expect(listed.reagents[0]!.fromVendor).toBeUndefined();
});
