import { eq } from "drizzle-orm";
import { gunzipSync } from "node:zlib";
import { db } from "../db";
import { commodityListings } from "../db/schema";
import type { StoredCommodity } from "./listing-recorder";

/** Cheapest first: price and the units listed at it. */
export type PriceLevel = [price: number, units: number];

/** Dear listings beyond this are never bought to fill an order, and some items have thousands. */
const MAX_LEVELS = 200;

export interface Depth {
  levels: PriceLevel[];
  /** Everything listed, also beyond the last level here. */
  listed: number;
}

/** Adds up the listings of every item by price. */
export function priceLevels(listings: Iterable<StoredCommodity>): Map<number, PriceLevel[]> {
  const items = new Map<number, Map<number, number>>();
  for (const [, itemId, price, quantity] of listings) {
    let levels = items.get(itemId);
    if (!levels) items.set(itemId, levels = new Map());
    levels.set(price, (levels.get(price) ?? 0) + quantity);
  }
  return new Map([...items].map(([itemId, levels]) => [itemId, [...levels].sort((a, b) => a[0] - b[0])]));
}

const cache = new Map<string, { observedAt: number; depths: Promise<Map<number, Depth>> }>();

async function load(regionId: string): Promise<Map<number, Depth>> {
  const [row] = await db.select({ listings: commodityListings.listings }).from(commodityListings).where(eq(commodityListings.regionId, regionId));
  if (!row) return new Map();
  const levels = priceLevels(JSON.parse(gunzipSync(row.listings).toString()) as StoredCommodity[]);
  return new Map([...levels].map(([itemId, all]) => [itemId, { levels: all.slice(0, MAX_LEVELS), listed: all.reduce((sum, [, units]) => sum + units, 0) }]));
}

/** Current listings of every commodity by price. Unpacked once per price refresh. */
export async function getCommodityDepths(regionId: string): Promise<{ observedAt: Date; depths: Map<number, Depth> } | null> {
  const [latest] = await db.select({ observedAt: commodityListings.observedAt }).from(commodityListings).where(eq(commodityListings.regionId, regionId));
  if (!latest) return null;
  const observedAt = latest.observedAt.getTime();
  let entry = cache.get(regionId);
  if (entry?.observedAt !== observedAt) {
    entry = { observedAt, depths: load(regionId) };
    cache.set(regionId, entry);
    entry.depths.catch(() => cache.delete(regionId));
  }
  return { observedAt: latest.observedAt, depths: await entry.depths };
}
