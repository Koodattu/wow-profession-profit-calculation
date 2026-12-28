import { sql } from "drizzle-orm";
import { game } from "../config/game";
import { db } from "../db";
import type { StoredRealmListing } from "../db/schema";
import { catalogItem, gearTraits } from "./item-catalog";
import type { MarketAnalytics } from "./market-analytics";
import { AUCTION_CUT } from "./profit-policy";
import { canDisenchant } from "./recipe-details";

// The game client says which item levels disenchant alike, but not into what how
// often. Blizzard has published no odds, so these are Classic's, as listed by
// https://warcraft.wiki.gg/wiki/Disenchanting_tables.

const DUST = { strange: 10940, soul: 11083, vision: 11137, dream: 11176, illusion: 16204 };
const ESSENCE = {
  lesserMagic: 10938, greaterMagic: 10939, lesserAstral: 10998, greaterAstral: 11082, lesserMystic: 11134, greaterMystic: 11135,
  lesserNether: 11174, greaterNether: 11175, lesserEternal: 16202, greaterEternal: 16203,
};
const SHARD = {
  smallGlimmering: 10978, largeGlimmering: 11084, smallGlowing: 11138, largeGlowing: 11139, smallRadiant: 11177, largeRadiant: 11178,
  smallBrilliant: 14343, largeBrilliant: 14344,
};
const NEXUS = 20725;

interface Bracket {
  upTo: number;
  dust: [itemId: number, average: number];
  essence: [itemId: number, average: number];
  /** From green items, and from blue ones. */
  shard: number;
  /** Chance of dust, essence and shard from green armor, then from green weapons. */
  armor: [number, number, number];
  weapon: [number, number, number];
}

const usual = { armor: [0.75, 0.2, 0.05], weapon: [0.2, 0.75, 0.05] } satisfies Partial<Bracket>;
const late = { armor: [0.75, 0.2, 0.05], weapon: [0.22, 0.75, 0.03] } satisfies Partial<Bracket>;
const BRACKETS: Bracket[] = [
  { upTo: 15, dust: [DUST.strange, 1.5], essence: [ESSENCE.lesserMagic, 1.5], shard: SHARD.smallGlimmering, armor: [0.8, 0.2, 0], weapon: [0.2, 0.8, 0] },
  { upTo: 20, dust: [DUST.strange, 2.5], essence: [ESSENCE.greaterMagic, 1.5], shard: SHARD.smallGlimmering, ...usual },
  { upTo: 25, dust: [DUST.strange, 5], essence: [ESSENCE.lesserAstral, 1.5], shard: SHARD.smallGlimmering, armor: [0.75, 0.15, 0.1], weapon: [0.15, 0.75, 0.1] },
  { upTo: 30, dust: [DUST.soul, 1.5], essence: [ESSENCE.greaterAstral, 1.5], shard: SHARD.largeGlimmering, ...usual },
  { upTo: 35, dust: [DUST.soul, 3.5], essence: [ESSENCE.lesserMystic, 1.5], shard: SHARD.smallGlowing, ...usual },
  { upTo: 40, dust: [DUST.vision, 1.5], essence: [ESSENCE.greaterMystic, 1.5], shard: SHARD.largeGlowing, ...usual },
  { upTo: 45, dust: [DUST.vision, 3.5], essence: [ESSENCE.lesserNether, 1.5], shard: SHARD.smallRadiant, ...usual },
  { upTo: 50, dust: [DUST.dream, 1.5], essence: [ESSENCE.greaterNether, 1.5], shard: SHARD.largeRadiant, ...usual },
  { upTo: 55, dust: [DUST.dream, 3.5], essence: [ESSENCE.lesserEternal, 1.5], shard: SHARD.smallBrilliant, ...late },
  { upTo: 60, dust: [DUST.illusion, 1.5], essence: [ESSENCE.greaterEternal, 1.5], shard: SHARD.largeBrilliant, ...late },
  { upTo: 65, dust: [DUST.illusion, 3.5], essence: [ESSENCE.greaterEternal, 2.5], shard: SHARD.largeBrilliant, ...late },
];
const LOWEST_LEVEL = 5;
const WEAPON = 2;
const ARMOR = 4;

export interface DisenchantResult { itemId: number; chance: number; quantity: number }

/** What one piece of gear turns into on average. Null when it cannot be disenchanted or nobody knows. */
export function disenchantResults(itemId: number): DisenchantResult[] | null {
  if (game.id !== "forever" || !canDisenchant(itemId)) return null;
  const gear = gearTraits(itemId);
  const quality = catalogItem(itemId)?.quality;
  if (!gear || gear.level < LOWEST_LEVEL || (gear.classId !== WEAPON && gear.classId !== ARMOR)) return null;
  const bracket = BRACKETS.find(({ upTo }) => gear.level <= upTo);
  if (!bracket) return null;
  if (quality === 2) {
    const [dust, essence, shard] = gear.classId === WEAPON ? bracket.weapon : bracket.armor;
    return [
      { itemId: bracket.dust[0], chance: dust, quantity: bracket.dust[1] },
      { itemId: bracket.essence[0], chance: essence, quantity: bracket.essence[1] },
      { itemId: bracket.shard, chance: shard, quantity: 1 },
    ].filter(({ chance }) => chance > 0);
  }
  if (quality === 3) {
    return gear.level > 55
      ? [{ itemId: bracket.shard, chance: 0.995, quantity: 1 }, { itemId: NEXUS, chance: 0.005, quantity: 1 }]
      : [{ itemId: bracket.shard, chance: 1, quantity: 1 }];
  }
  if (quality === 4 && gear.level >= 40) {
    return gear.level > 55 ? [{ itemId: NEXUS, chance: 1, quantity: gear.level > 60 ? 1.5 : 1 }] : [{ itemId: bracket.shard, chance: 1, quantity: 3 }];
  }
  return null;
}

/** What the materials bring on average after the auction cut. Null while one that matters has no price. */
export function disenchantValue(itemId: number, analytics: MarketAnalytics): number | null {
  const results = disenchantResults(itemId);
  if (!results) return null;
  let value = 0;
  for (const { itemId: material, chance, quantity } of results) {
    const stats = analytics.stats.get(material);
    // Without a price for a rare extra the rest is still a floor.
    if (!stats) {
      if (chance > 0.1) return null;
      continue;
    }
    // One dear listing is no price to count on.
    value += chance * quantity * Math.min(stats.price, stats.typical ?? stats.price);
  }
  return Math.floor(value * (1 - AUCTION_CUT));
}

export interface DisenchantFlip {
  itemId: number;
  buyPrice: number;
  /** What the materials bring on average after the auction cut. */
  value: number;
  profit: number;
  roi: number;
  /** Listings cheap enough to disenchant at a profit, and what they bring together. */
  units: number;
  total: number;
}

/** Below this the average hides too much luck. */
const MIN_ROI = 0.15;

/** Gear listed for less than its materials, best total first. */
export async function findDisenchantFlips(regionId: string, analytics: MarketAnalytics): Promise<DisenchantFlip[]> {
  const rows = await db.execute<{ item_id: number; listings: StoredRealmListing[] | null }>(sql`
    SELECT item_id, listings FROM realm_latest WHERE region_id = ${regionId}
  `);
  const prices = new Map<number, number[]>();
  for (const { item_id: itemId, listings } of rows) {
    for (const [, buyout, quantity] of listings ?? []) {
      const known = prices.get(itemId);
      const price = Math.round(buyout / quantity);
      if (known) known.push(price);
      else prices.set(itemId, [price]);
    }
  }
  return [...prices].flatMap(([itemId, listed]): DisenchantFlip[] => {
    const value = disenchantValue(itemId, analytics);
    if (value === null) return [];
    const cheap = listed.filter((price) => value - price >= Math.max(1, price * MIN_ROI));
    if (!cheap.length) return [];
    const buyPrice = Math.min(...cheap);
    return [{ itemId, buyPrice, value, profit: value - buyPrice, roi: (value - buyPrice) / Math.max(1, buyPrice), units: cheap.length, total: cheap.reduce((sum, price) => sum + value - price, 0) }];
  }).sort((a, b) => b.total - a.total);
}
