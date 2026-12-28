import { sql } from "drizzle-orm";
import { ACTIVE_REGIONS } from "../config/regions";
import { db } from "../db";
import { gearTraits, suffixName, type GearTraits } from "./item-catalog";

// Almost any green item of WoW Forever can drop with almost any random ending,
// and the ending decides the price: "of Shadow Wrath" sells for several times
// what the same boots bring otherwise. One exact combination sells too rarely to
// have a price of its own, so what an ending is worth is learned from every item
// that sold with it, by item level and by kind of gear, in all auction houses.

/** Sales older than this many days count half. */
const HALF_LIFE = 5;
const WINDOW_DAYS = 14;
/** Beyond this many, further sales of one version say little new. */
const ENOUGH_SALES = 9;
const ENOUGH_ENDED = 20;
const ROUNDS = 12;
/** With fewer sales than this of its own, a version is not worth more than its ending and item say. */
const MIN_OWN_SALES = 3;

/** What became of one item with one ending in one auction house. */
export interface EndingSales {
  regionId: string;
  itemId: number;
  /** Item bonus ID of the ending. */
  bonus: number;
  sold: number;
  /** Everything that sold, expired or was cancelled. */
  ended: number;
  /** The same two, with older days counting less. */
  recentSold: number;
  recentEnded: number;
  /** Average logarithm of the sale price, or null when none sold. */
  price: number | null;
}

export interface EndingValue {
  /** Copper it should sell for. */
  price: number;
  /** How many times the price of the same item with an average ending. */
  factor: number;
  /** Share of listings that should sell. */
  sellRate: number;
  /** Sales of this exact version in this house, and of the same ending on similar gear in every house. */
  own: number;
  similar: number;
}

/** Item level ranges that endings are compared in. The first holds them all. */
export const LEVEL_RANGES = [[1, 99], [1, 19], [20, 29], [30, 39], [40, 49], [50, 59], [60, 99]] as const;

export interface EndingSummary {
  suffix: string;
  /** One entry for every range of `LEVEL_RANGES`, null without sales. */
  levels: Array<{ factor: number; sellRate: number; sold: number; price: number } | null>;
}

const KINDS = ["cloth", "leather", "mail", "plate", "shield", "cloak", "jewelry", "one-hand", "two-hand", "dagger", "staff", "wand", "ranged"] as const;
const WEAPON = 2;
const CLOAK = 16;
const TWO_HAND = 17;

/** Gear the same buyers compare: a caster looks at cloth, daggers and staves, a warrior at plate. */
function kindOf({ classId, subclassId, slot }: GearTraits): number {
  const kind = classId === WEAPON
    ? ({ 2: "ranged", 3: "ranged", 10: "staff", 15: "dagger", 18: "ranged", 19: "wand" } as const)[subclassId] ?? (slot === TWO_HAND ? "two-hand" : "one-hand")
    : slot === CLOAK ? "cloak" : ({ 1: "cloth", 2: "leather", 3: "mail", 4: "plate", 6: "shield" } as const)[subclassId] ?? "jewelry";
  return KINDS.indexOf(kind);
}

/**
 * What a price or sell rate is made of, from what most sales share to what only
 * this version has. Each part is held back by its strength until enough sales
 * back it, so a rare combination falls back on its ending, level and kind.
 */
const PARTS = ["level", "kind", "slot", "ending", "endingLevel", "endingKind", "endingLevelKind", "item", "house", "version", "own"] as const;
type Part = (typeof PARTS)[number];
const ENDING_PARTS: readonly Part[] = ["ending", "endingLevel", "endingKind", "endingLevelKind"];
const PRICE_STRENGTH: Record<Part, number> = { level: 2, kind: 5, slot: 5, ending: 5, endingLevel: 2, endingKind: 2, endingLevelKind: 2, item: 3, house: 5, version: 1, own: 1 };
const RATE_STRENGTH = Object.fromEntries(PARTS.map((part) => [part, 40])) as Record<Part, number>;
const bandOf = (level: number) => Math.floor(level / 10);

type Keys = Record<Part, number>;
function keysOf(house: number, itemId: number, ending: number, traits: GearTraits): Keys {
  const kind = kindOf(traits);
  const band = bandOf(traits.level);
  const version = itemId * 64 + ending;
  return {
    level: Math.floor(traits.level / 5), kind: kind * 16 + band, slot: (kind * 32 + traits.slot) * 16 + band,
    ending, endingLevel: ending * 16 + band, endingKind: ending * 16 + kind, endingLevelKind: (ending * 16 + kind) * 16 + band,
    item: itemId, house: house * 16 + band, version, own: version * 8 + house,
  };
}

interface Observation { keys: Keys; value: number; weight: number }

/** Adds up the parts that explain the observations, each averaged over what the others leave unexplained. */
class PartsModel {
  private base = 0;
  private readonly effects = new Map<Part, Map<number, number>>();

  constructor(observations: readonly Observation[], strength: Record<Part, number>) {
    const total = observations.reduce((sum, { weight }) => sum + weight, 0);
    this.base = total ? observations.reduce((sum, { value, weight }) => sum + value * weight, 0) / total : 0;
    const columns = PARTS.map((part) => {
      const index = new Map<number, number>();
      const rows = Int32Array.from(observations, ({ keys }) => {
        let position = index.get(keys[part]);
        if (position === undefined) index.set(keys[part], position = index.size);
        return position;
      });
      const weights = new Float64Array(index.size);
      rows.forEach((position, row) => { weights[position]! += observations[row]!.weight; });
      return { part, index, rows, weights, effect: new Float64Array(index.size) };
    });
    const rest = Float64Array.from(observations, ({ value }) => value - this.base);
    for (let round = 0; round < ROUNDS; round++) {
      for (const { part, rows, weights, effect } of columns) {
        const sums = new Float64Array(effect.length);
        rows.forEach((position, row) => { sums[position]! += observations[row]!.weight * (rest[row]! + effect[position]!); });
        const next = sums.map((sum, position) => sum / (weights[position]! + strength[part]));
        rows.forEach((position, row) => { rest[row]! += effect[position]! - next[position]!; });
        effect.set(next);
      }
    }
    for (const { part, index, effect } of columns) this.effects.set(part, new Map([...index].map(([key, position]) => [key, effect[position]!])));
  }

  estimate(keys: Keys, parts: readonly Part[] = PARTS): number {
    return parts.reduce((sum, part) => sum + (this.effects.get(part)!.get(keys[part]) ?? 0), parts === PARTS ? this.base : 0);
  }
}

export class EndingValues {
  /** Price effects of an average sale in each level range. Endings are compared with this. */
  private readonly average = new Map<number, number>();
  private readonly similar = new Map<number, number>();
  private readonly own = new Map<number, number>();
  private readonly summaries: EndingSummary[];

  constructor(private readonly price: PartsModel, private readonly rate: PartsModel, private readonly houses: readonly string[], private readonly names: readonly string[],
    versions: ReadonlyArray<{ keys: Keys; traits: GearTraits; ending: number; sold: number; ended: number; price: number | null }>) {
    const bands = new Map<number, { sum: number; sold: number }>();
    for (const { keys, traits, sold } of versions) {
      if (!sold) continue;
      this.similar.set(keys.endingLevelKind, (this.similar.get(keys.endingLevelKind) ?? 0) + sold);
      this.own.set(keys.own, sold);
      const band = bands.get(bandOf(traits.level)) ?? { sum: 0, sold: 0 };
      band.sum += price.estimate(keys, ENDING_PARTS) * sold;
      band.sold += sold;
      bands.set(bandOf(traits.level), band);
    }
    for (const [band, { sum, sold }] of bands) this.average.set(band, sum / sold);

    const totals = new Map<number, Array<{ factor: number; sold: number; ended: number; price: number }>>();
    for (const { keys, traits, ending, sold, ended, price: known } of versions) {
      let levels = totals.get(ending);
      if (!levels) totals.set(ending, levels = LEVEL_RANGES.map(() => ({ factor: 0, sold: 0, ended: 0, price: 0 })));
      const effect = known === null ? 0 : this.endingEffect(keys, traits);
      LEVEL_RANGES.forEach(([from, to], range) => {
        if (traits.level < from || traits.level > to) return;
        const level = levels[range]!;
        level.ended += ended;
        if (known === null) return;
        level.sold += sold;
        level.factor += effect * sold;
        level.price += known * sold;
      });
    }
    this.summaries = [...totals].map(([ending, levels]) => ({ suffix: names[ending]!, levels: levels.map(({ factor, sold, ended, price }) =>
      (sold ? { factor: Math.exp(factor / sold), sellRate: sold / ended, sold, price: Math.round(Math.exp(price / sold)) } : null)) }));
  }

  private endingEffect(keys: Keys, traits: GearTraits): number {
    return this.price.estimate(keys, ENDING_PARTS) - (this.average.get(bandOf(traits.level)) ?? 0);
  }

  /** What one item with one ending is worth in a house, or null for an ending that never sold. */
  valueOf(regionId: string, itemId: number, bonus: number): EndingValue | null {
    const traits = gearTraits(itemId);
    const ending = this.names.indexOf(suffixName(bonus) ?? "");
    if (!traits || ending < 0) return null;
    const keys = keysOf(this.houses.indexOf(regionId), itemId, ending, traits);
    const own = this.own.get(keys.own) ?? 0;
    const estimate = this.price.estimate(keys);
    const shared = estimate - this.price.estimate(keys, ["version", "own"]);
    return {
      price: Math.round(Math.exp(own < MIN_OWN_SALES ? Math.min(estimate, shared) : estimate)), factor: Math.exp(this.endingEffect(keys, traits)),
      sellRate: Math.min(0.95, Math.max(0.02, this.rate.estimate(keys))),
      own, similar: this.similar.get(keys.endingLevelKind) ?? 0,
    };
  }

  /** Every ending by item level. */
  endings(): EndingSummary[] {
    return this.summaries;
  }
}

export function learnEndingValues(sales: readonly EndingSales[], houses: readonly string[]): EndingValues {
  const names: string[] = [];
  const rows = sales.flatMap(({ regionId, itemId, bonus, sold, ended, recentSold, recentEnded, price }) => {
    const name = suffixName(bonus);
    const traits = gearTraits(itemId);
    const house = houses.indexOf(regionId);
    if (!name || !traits || house < 0 || !ended) return [];
    let ending = names.indexOf(name);
    if (ending < 0) ending = names.push(name) - 1;
    return [{ keys: keysOf(house, itemId, ending, traits), traits, ending, sold, ended, recentSold, recentEnded, price }];
  });
  const price = new PartsModel(rows.flatMap((row) => (row.price === null ? [] : [{ keys: row.keys, value: row.price, weight: Math.sqrt(Math.min(row.recentSold, ENOUGH_SALES)) }])), PRICE_STRENGTH);
  const rate = new PartsModel(rows.map((row) => ({ keys: row.keys, value: row.recentSold / row.recentEnded, weight: Math.min(row.recentEnded, ENOUGH_ENDED) })), RATE_STRENGTH);
  return new EndingValues(price, rate, houses, names, rows);
}

async function load(): Promise<EndingValues> {
  const rows = await db.execute<{ region_id: string; item_id: number; version: number; sold: number; ended: number; recent_sold: number; recent_ended: number; price: number | null }>(sql`
    SELECT region_id, item_id, version, sum(sold)::float8 AS sold, sum(ended)::float8 AS ended, sum(sold * recent)::float8 AS recent_sold, sum(ended * recent)::float8 AS recent_ended,
      (sum(ln(sold_value::float8 / nullif(sold, 0)) * sqrt(sold) * recent) FILTER (WHERE sold_value > 0) / nullif(sum(sqrt(sold) * recent) FILTER (WHERE sold_value > 0), 0))::float8 AS price
    FROM (
      SELECT region_id, item_id, version, sold, sold + expired + cancelled AS ended, sold_value, power(0.5::float8, ((now() AT TIME ZONE 'UTC')::date - day) / ${HALF_LIFE}::float8) AS recent
      FROM listing_outcomes WHERE version <> 0 AND region_id = ANY(${sql.param([...ACTIVE_REGIONS])}::text[]) AND day > (now() AT TIME ZONE 'UTC')::date - ${WINDOW_DAYS}::int
    ) outcomes GROUP BY region_id, item_id, version
  `);
  return learnEndingValues(Array.from(rows, (row) => ({
    regionId: row.region_id, itemId: row.item_id, bonus: row.version, sold: row.sold, ended: row.ended, recentSold: row.recent_sold, recentEnded: row.recent_ended, price: row.price,
  })), ACTIVE_REGIONS);
}

const CACHE_MS = 60 * 60_000;
let known: { at: number; values: EndingValues } | null = null;
let loading: Promise<EndingValues> | null = null;

/** Learned from the last two weeks of sales. After an hour the old values are served while new ones are learned. */
export async function getEndingValues(): Promise<EndingValues> {
  if (known && Date.now() - known.at < CACHE_MS) return known.values;
  loading ??= load().then((values) => {
    known = { at: Date.now(), values };
    return values;
  }).finally(() => { loading = null; });
  if (!known) return loading;
  loading.catch((error) => console.error("[EndingValues] Could not learn from the latest sales:", error));
  return known.values;
}
