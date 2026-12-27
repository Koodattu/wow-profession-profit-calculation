/** Game icons for places in the site, so navigation speaks the player's language. */
export const SECTOR_ICONS: Record<string, string> = {
  all: "inv_misc_coin_02", herbs: "trade_herbalism", metal: "trade_mining", cloth: "trade_tailoring", leather: "inv_misc_pelt_wolf_01",
  enchanting: "inv_enchant_dustarcane", jewelcrafting: "inv_misc_gem_01", inscription: "inv_inscription_tradeskill01", parts: "inv_misc_gear_01",
  cooking: "trade_fishing", potions: "trade_alchemy", food: "inv_misc_food_15", enchants: "trade_engraving", gems: "inv_jewelcrafting_livingruby_03",
};

const PROFESSION_ICONS: Record<string, string> = {
  Alchemy: "trade_alchemy", Blacksmithing: "trade_blacksmithing", Cooking: "inv_misc_food_15", Enchanting: "trade_engraving",
  Engineering: "trade_engineering", Inscription: "inv_inscription_tradeskill01", Jewelcrafting: "inv_misc_gem_01",
  Leatherworking: "inv_misc_armorkit_17", Tailoring: "trade_tailoring",
  "First Aid": "spell_holy_sealofsacrifice", Fishing: "trade_fishing", Herbalism: "trade_herbalism", Mining: "trade_mining", Skinning: "inv_misc_pelt_wolf_01",
};

/** "Midnight Alchemy" is shown as "Alchemy" where the expansion is already clear. */
export function professionShortName(name: string): string {
  return Object.keys(PROFESSION_ICONS).find((profession) => name.endsWith(profession)) ?? name;
}

export function professionIcon(name: string): string {
  return PROFESSION_ICONS[professionShortName(name)] ?? "inv_misc_book_09";
}
