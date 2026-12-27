import { sql } from "drizzle-orm";
import { game } from "../config/game";
import { db } from "../db";
import type { StoredRealmListing } from "../db/schema";
import { suffixBonus, suffixName } from "./item-catalog";
import { median } from "./market-analytics";
import { AUCTION_CUT } from "./profit-policy";
import type { RegionSales, Sales } from "./sales";

// One sale can be a mistake. Three at a similar price are a market.
const MIN_SALES = 3;
const MIN_SELL_RATE = 0.2;
const MIN_ROI = 0.15;
const MIN_ENDING_LISTINGS = 30;

export interface GearFlip {
  itemId: number;
  suffix: string | null;
  buyPrice: number;
  sellPrice: number;
  /** Median price of recent sales. */
  usual: number;
  /** Other listings of the same version. */
  competing: number;
  profit: number;
  roi: number;
  sales: Sales;
}

export interface Ending {
  suffix: string;
  /** Items that sold with this ending. */
  items: number;
  sold: number;
  soldPerDay: number;
  sellRate: number;
  /** Sale price against the other endings of the same items, as a fraction. */
  premium: number | null;
}

/** Listings priced below what the same version of the item sells for. Forever only: its gear differs by ending alone. */
export async function findGearFlips(regionId: string, sales: RegionSales): Promise<GearFlip[]> {
  const wanted = [...sales.versions].filter(([, version]) => version.sold >= MIN_SALES && (version.sellRate ?? 0) >= MIN_SELL_RATE && version.price);
  if (!wanted.length) return [];
  const itemIds = [...new Set(wanted.map(([key]) => Number(key.split(":")[0])))];
  const rows = await db.execute<{ item_id: number; bonus_lists: number[]; listings: StoredRealmListing[] | null }>(sql`
    SELECT latest.item_id, variant.bonus_lists, latest.listings
    FROM realm_latest latest JOIN realm_variants variant ON variant.id = latest.variant_id
    WHERE latest.region_id = ${regionId} AND latest.item_id = ANY(${sql.param(itemIds)}::int[])
  `);
  const prices = new Map<string, number[]>();
  for (const row of rows) {
    const key = `${row.item_id}:${suffixBonus(row.bonus_lists)}`;
    const known = prices.get(key) ?? [];
    for (const [, buyout, quantity] of row.listings ?? []) known.push(Math.round(buyout / quantity));
    prices.set(key, known);
  }
  return wanted.flatMap(([key, version]) => {
    const listed = (prices.get(key) ?? []).sort((a, b) => a - b);
    const buyPrice = listed[0];
    if (buyPrice === undefined) return [];
    const usual = version.price!;
    // The next cheapest listing would be bought before a dearer one.
    const sellPrice = Math.min(usual, listed[1] ?? usual);
    const profit = Math.floor(sellPrice * (1 - AUCTION_CUT)) - buyPrice;
    const roi = profit / buyPrice;
    if (profit < game.minCraftProfit || roi < MIN_ROI) return [];
    const [itemId, bonus] = key.split(":").map(Number);
    return [{ itemId: itemId!, suffix: suffixName(bonus!), buyPrice, sellPrice, usual, competing: listed.length - 1, profit, roi, sales: version }];
    // What a listing is worth on average, because some of them never sell.
  }).sort((a, b) => b.profit * b.sales.sellRate! - a.profit * a.sales.sellRate!);
}

/** How well each random ending sells, over all items that can have it. */
export function summarizeEndings(sales: RegionSales): Ending[] {
  const byItem = new Map<number, Array<[bonus: number, sales: Sales]>>();
  for (const [key, version] of sales.versions) {
    const [itemId, bonus] = key.split(":").map(Number);
    if (!bonus) continue;
    const versions = byItem.get(itemId!) ?? [];
    versions.push([bonus, version]);
    byItem.set(itemId!, versions);
  }
  // Several bonus IDs share one name.
  const endings = new Map<string, { items: number; sold: number; ended: number; soldPerDay: number; ratios: number[] }>();
  for (const versions of byItem.values()) {
    for (const [bonus, version] of versions) {
      const name = suffixName(bonus)!;
      let ending = endings.get(name);
      if (!ending) endings.set(name, ending = { items: 0, sold: 0, ended: 0, soldPerDay: 0, ratios: [] });
      ending.items += Number(version.sold > 0);
      ending.sold += version.sold;
      ending.ended += version.ended;
      ending.soldPerDay += version.soldPerDay;
      const others = median(versions.flatMap(([other, { price }]) => (suffixName(other) === name || price === null ? [] : [price])));
      if (version.price && others > 0) ending.ratios.push(Math.log(version.price / others));
    }
  }
  return [...endings].flatMap(([suffix, { ended, ratios, ...ending }]) => ended < MIN_ENDING_LISTINGS ? [] : [{
    suffix, ...ending, sellRate: ending.sold / ended, premium: ratios.length >= 5 ? Math.exp(median(ratios)) - 1 : null,
  }]).sort((a, b) => b.sellRate - a.sellRate);
}
