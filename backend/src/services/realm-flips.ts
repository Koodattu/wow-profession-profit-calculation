import { inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { realmVariants } from "../db/schema";
import { getGearData } from "./gear-data";
import { decodeGear } from "./gear-decoder";
import { catalogItem, petVersion, type PetVersion } from "./item-catalog";
import { AUCTION_CUT, MAX_PRICE } from "./profit-policy";
import { MIN_SALES_DAYS, type RegionSales } from "./sales";

const MIN_REALMS = 20;
const MAX_ROI = 9;

/** Endings added to every item's record, so one lucky sale does not count as a sure one. */
const DOUBT = 10;

interface VariantMarket {
  itemId: number;
  variantId: number;
  realms: number;
  /** A quarter of realms are cheaper than this. */
  usual: number;
  cheapest: { realmId: number; price: number };
}

export interface RealmFlip {
  itemId: number;
  variantId: number;
  realms: number;
  buyRealmId: number;
  buyPrice: number;
  /** null when any realm at the usual price will do. */
  sellRealmId: number | null;
  sellPrice: number;
  /** Lowest competing listing on the selling realm. Null when nobody sells it there. */
  competing: number | null;
  profit: number;
  roi: number;
  itemLevel: number | null;
  pet: PetVersion | null;
}

export const FLIP_KINDS = ["gear", "pets", "recipes", "other"] as const;
export type FlipKind = (typeof FLIP_KINDS)[number];

function kindOf(itemId: number): FlipKind {
  switch (catalogItem(itemId)?.classId) {
    case 2: case 4: return "gear";
    case 17: return "pets";
    case 9: return "recipes";
    default: return "other";
  }
}

const cache = new Map<string, { key: string; markets: Promise<VariantMarket[]> }>();

/** Rough chance that a listing of the item finds a buyer. The same for every item until sales were counted long enough. */
export function sellChance(itemId: number, sales: Pick<RegionSales, "days" | "items">): number {
  if (sales.days < MIN_SALES_DAYS) return 1;
  const { sold, ended } = sales.items.get(itemId) ?? { sold: 0, ended: 0 };
  return sold / (ended + DOUBT);
}

async function loadMarkets(regionId: string): Promise<VariantMarket[]> {
  const rows = await db.execute<{ item_id: number; variant_id: number; realms: number; usual: string; price: string; realm_id: number }>(sql`
    SELECT item_id, variant_id, count(*)::int AS realms, percentile_disc(0.25) WITHIN GROUP (ORDER BY min_buyout) AS usual,
      min(min_buyout) AS price, (array_agg(connected_realm_id ORDER BY min_buyout, connected_realm_id))[1] AS realm_id
    FROM realm_latest
    WHERE region_id = ${regionId}
    GROUP BY item_id, variant_id HAVING count(*) >= ${MIN_REALMS}
  `);
  return rows.map((row) => ({
    itemId: row.item_id, variantId: row.variant_id, realms: row.realms, usual: Number(row.usual),
    cheapest: { realmId: row.realm_id, price: Number(row.price) },
  })).filter((market) => market.usual <= MAX_PRICE);
}

export interface RealmFlipQuery {
  regionId: string;
  connectedRealmId: number;
  /** Changes whenever realm prices were refreshed. */
  observationKey: string;
  direction: "to" | "from";
  kind?: FlipKind;
  sales: RegionSales;
}

export type RealmFlipCandidate = Omit<RealmFlip, "itemLevel" | "pet">;

/** Every variant's market in the region. Slow to add up, so it is done once per price refresh. */
export function getVariantMarkets(regionId: string, observationKey: string): Promise<VariantMarket[]> {
  let entry = cache.get(regionId);
  if (entry?.key !== observationKey) {
    entry = { key: observationKey, markets: loadMarkets(regionId) };
    cache.set(regionId, entry);
    entry.markets.catch(() => cache.delete(regionId));
  }
  return entry!.markets;
}

/**
 * Exact item versions bought on one realm and sold on another. The usual price
 * is the lower quartile of realms, because one realm's high listing is not a sale.
 * Profits count for as much as the item is likely to sell.
 */
export async function findRealmFlips(query: RealmFlipQuery): Promise<RealmFlipCandidate[]> {
  const { regionId, connectedRealmId, direction } = query;
  const [markets, local] = await Promise.all([getVariantMarkets(regionId, query.observationKey), db.execute<{ item_id: number; variant_id: number; price: string }>(sql`
    SELECT item_id, variant_id, min_buyout AS price FROM realm_latest WHERE region_id = ${regionId} AND connected_realm_id = ${connectedRealmId}
  `)]);
  const here = new Map(local.map((row) => [`${row.item_id}:${row.variant_id}`, Number(row.price)]));
  const flips: RealmFlipCandidate[] = [];
  for (const { itemId, variantId, realms, usual, cheapest } of markets) {
    if (query.kind && kindOf(itemId) !== query.kind) continue;
    const price = here.get(`${itemId}:${variantId}`) ?? null;
    const trade = direction === "to"
      ? cheapest.realmId === connectedRealmId ? null : { buyRealmId: cheapest.realmId, buyPrice: cheapest.price, sellRealmId: connectedRealmId, sellPrice: Math.min(price ?? usual, usual), competing: price }
      : price === null ? null : { buyRealmId: connectedRealmId, buyPrice: price, sellRealmId: null, sellPrice: usual, competing: usual };
    if (!trade) continue;
    const profit = Math.floor(trade.sellPrice * (1 - AUCTION_CUT)) - trade.buyPrice;
    const roi = profit / trade.buyPrice;
    if (profit >= 100 * 10_000 && roi >= 0.15 && roi <= MAX_ROI) flips.push({ itemId, variantId, realms, ...trade, profit, roi });
  }
  const expected = (flip: RealmFlipCandidate) => flip.profit * sellChance(flip.itemId, query.sales);
  return flips.sort((a, b) => expected(b) - expected(a) || b.profit - a.profit);
}

export async function describeVariants(flips: RealmFlipCandidate[]): Promise<RealmFlip[]> {
  if (flips.length === 0) return [];
  const variants = new Map((await db.select().from(realmVariants).where(inArray(realmVariants.id, flips.map((flip) => flip.variantId)))).map((row) => [row.id, row]));
  const gear = getGearData();
  return flips.map((flip) => {
    const variant = variants.get(flip.variantId)!;
    return {
      ...flip,
      itemLevel: kindOf(flip.itemId) === "gear" ? decodeGear({ itemId: flip.itemId, context: variant.context, bonusLists: variant.bonusLists, modifiers: variant.modifiers }, gear).itemLevel : null,
      pet: petVersion(variant),
    };
  });
}
