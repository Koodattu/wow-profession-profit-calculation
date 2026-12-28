import { sql } from "drizzle-orm";
import { game } from "../config/game";
import { db } from "../db";
import type { StoredRealmListing } from "../db/schema";
import { getEndingValues, type EndingSummary, type EndingValue } from "./ending-values";
import { suffixBonus, suffixName } from "./item-catalog";
import { AUCTION_CUT } from "./profit-policy";
import { MIN_SALES_DAYS, type RegionSales } from "./sales";

/** Items without an ending have only their own sales to go by. One can be a mistake, three at a similar price are a market. */
const MIN_OWN_SALES = 3;
/** Sales of an ending on similar gear before its worth is trusted. */
const MIN_SIMILAR_SALES = 15;
const MIN_SELL_RATE = 0.15;
const MIN_ROI = 0.25;

export interface GearFlip {
  itemId: number;
  suffix: string | null;
  buyPrice: number;
  sellPrice: number;
  /** What it is worth going by past sales. */
  worth: number;
  /** How many times the price of the same item with an average ending. Null without an ending. */
  factor: number | null;
  /** Other listings of the same version. */
  competing: number;
  profit: number;
  roi: number;
  /** Share of listings like this that sell. */
  sellRate: number;
  /** Sales the worth is based on: of this version, and of its ending on similar gear in every house. */
  own: number;
  similar: number;
}

export interface GearListingRow { itemId: number; bonusLists: number[]; listings: StoredRealmListing[] | null }

/** Picks the listings worth clearly more than they cost. `valueOf` answers for an item and the bonus ID of its ending, 0 without one. */
export function pickGearFlips(rows: Iterable<GearListingRow>, valueOf: (itemId: number, bonus: number) => EndingValue | null): GearFlip[] {
  const prices = new Map<string, { itemId: number; bonus: number; listed: number[] }>();
  for (const { itemId, bonusLists, listings } of rows) {
    const bonus = suffixBonus(bonusLists);
    const key = `${itemId}:${bonus}`;
    let version = prices.get(key);
    if (!version) prices.set(key, version = { itemId, bonus, listed: [] });
    for (const [, buyout, quantity] of listings ?? []) version.listed.push(Math.round(buyout / quantity));
  }
  return [...prices.values()].flatMap(({ itemId, bonus, listed }) => {
    if (!listed.length) return [];
    const value = valueOf(itemId, bonus);
    if (!value || value.sellRate < MIN_SELL_RATE || (bonus ? value.similar < MIN_SIMILAR_SALES : value.own < MIN_OWN_SALES)) return [];
    listed.sort((a, b) => a - b);
    const buyPrice = listed[0]!;
    // The next cheapest listing would be bought before a dearer one.
    const sellPrice = Math.min(value.price, listed[1] ?? Infinity);
    const profit = Math.floor(sellPrice * (1 - AUCTION_CUT)) - buyPrice;
    const roi = profit / buyPrice;
    if (profit < game.minCraftProfit || roi < MIN_ROI) return [];
    return [{ itemId, suffix: bonus ? suffixName(bonus) : null, buyPrice, sellPrice, worth: value.price, factor: bonus ? value.factor : null,
      competing: listed.length - 1, profit, roi, sellRate: value.sellRate, own: value.own, similar: value.similar }];
    // What a listing is worth on average, because some of them never sell.
  }).sort((a, b) => b.profit * b.sellRate - a.profit * a.sellRate);
}

/** Listings priced below what their ending, or the item itself, sells for. Forever only: its gear differs by ending alone. */
export async function findGearFlips(regionId: string, sales: RegionSales): Promise<{ flips: GearFlip[]; endings: EndingSummary[] }> {
  if (sales.days < MIN_SALES_DAYS) return { flips: [], endings: [] };
  const values = await getEndingValues();
  const rows = await db.execute<{ item_id: number; bonus_lists: number[]; listings: StoredRealmListing[] | null }>(sql`
    SELECT latest.item_id, variant.bonus_lists, latest.listings
    FROM realm_latest latest JOIN realm_variants variant ON variant.id = latest.variant_id
    WHERE latest.region_id = ${regionId}
  `);
  const flips = pickGearFlips(Array.from(rows, (row) => ({ itemId: row.item_id, bonusLists: row.bonus_lists, listings: row.listings })), (itemId, bonus) => {
    if (bonus) return values.valueOf(regionId, itemId, bonus);
    const known = sales.versions.get(`${itemId}:0`);
    return known?.price && known.sellRate !== null ? { price: known.price, factor: 1, sellRate: known.sellRate, own: known.sold, similar: 0 } : null;
  });
  return { flips, endings: values.endings() };
}
