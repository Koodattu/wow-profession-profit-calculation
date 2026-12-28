import "./support/local-env";
import { describe, expect, test } from "bun:test";
import type { StoredRealmListing } from "../src/db/schema";
import type { EndingSales } from "../src/services/ending-values";

// Needs no database, but the catalog follows the game, which is read when modules load.
process.env.GAME = "forever";
const { learnEndingValues } = await import("../src/services/ending-values");
const { pickGearFlips } = await import("../src/services/gear-flips");

const HOUSES = ["eu-111", "eu-114"];
const [HOME, OTHER] = HOUSES as [string, string];
const [SHADOW, OWL, SPIRIT, TIGER] = [12_761, 12_691, 12_689, 12_727];
/** Cloth worn at item levels 40 to 49, and plate of the same levels. */
const CLOTH = [940, 1_716, 3_943, 6_415, 6_427, 7_063, 1_659, 3_940, 6_428, 7_064, 7_471, 7_521, 2_623, 2_624, 2_955, 5_608, 3_936, 4_329, 4_736, 7_476];
const PLATE = [7_918, 7_919, 7_921, 7_922, 7_926, 7_927, 7_928, 7_930, 7_933, 7_934, 7_935, 7_936, 7_937, 7_938, 7_939, 8_137, 8_138, 8_139, 8_140, 8_141];

const sale = (itemId: number, bonus: number, price: number, { sold = 2, ended = 4, regionId = HOME }: { sold?: number; ended?: number; regionId?: string } = {}): EndingSales =>
  ({ regionId, itemId, bonus, sold, ended, recentSold: sold, recentEnded: ended, price: Math.log(price) });

/** Every item sells for 10,000 with the Owl and for `shadow` with Shadow Wrath. */
const market = (items: number[], shadow: number) => items.flatMap((itemId) => [sale(itemId, OWL, 10_000), sale(itemId, SPIRIT, 5_000), sale(itemId, SHADOW, shadow)]);

describe("what an ending is worth", () => {
  test("is learned from other items, so one that never sold with it gets a price", () => {
    const [unseen, ...known] = CLOTH;
    const values = learnEndingValues([...market(known, 80_000), sale(unseen!, OWL, 10_000)], HOUSES);
    const shadow = values.valueOf(HOME, unseen!, SHADOW)!;
    const owl = values.valueOf(HOME, unseen!, OWL)!;
    expect(shadow.price).toBeWithin(55_000, 95_000);
    expect(owl.price).toBeWithin(8_000, 13_000);
    expect(shadow.factor).toBeGreaterThan(4 * owl.factor);
    expect(shadow).toMatchObject({ own: 0, similar: 38 });
    // An ending nobody has sold has no price.
    expect(values.valueOf(HOME, unseen!, TIGER)).toBeNull();
  });

  test("depends on who can wear it", () => {
    const values = learnEndingValues([...market(CLOTH, 80_000), ...market(PLATE, 6_000)], HOUSES);
    expect(values.valueOf(HOME, CLOTH[0]!, SHADOW)!.price).toBeGreaterThan(5 * values.valueOf(HOME, PLATE[0]!, SHADOW)!.price);
  });

  test("one lucky sale does not raise a price, many do", () => {
    const [item, ...others] = CLOTH;
    const priced = (sold: number) => learnEndingValues([...market(others, 20_000), sale(item!, OWL, 10_000), sale(item!, SHADOW, 200_000, { sold, ended: 2 * sold })], HOUSES).valueOf(HOME, item!, SHADOW)!.price;
    expect(priced(1)).toBeLessThan(40_000);
    expect(priced(9)).toBeGreaterThan(60_000);
  });

  test("one house learns from the other but keeps its own price level", () => {
    const rich = CLOTH.map((itemId) => sale(itemId, OWL, 30_000, { regionId: OTHER }));
    const values = learnEndingValues([...market(CLOTH, 80_000), ...rich], HOUSES);
    const [here, there] = [values.valueOf(HOME, CLOTH[0]!, SHADOW)!, values.valueOf(OTHER, CLOTH[0]!, SHADOW)!];
    expect(there).toMatchObject({ own: 0 });
    expect(there.price).toBeGreaterThan(here.price * 1.2);
  });

  test("sell rates stay near what similar gear does until a version has enough of its own", () => {
    const [item, ...others] = CLOTH;
    const values = learnEndingValues([...others.map((itemId) => sale(itemId, OWL, 10_000, { sold: 3, ended: 10 })), sale(item!, OWL, 10_000, { sold: 1, ended: 1 })], HOUSES);
    expect(values.valueOf(HOME, item!, OWL)!.sellRate).toBeWithin(0.25, 0.4);
  });

  test("endings are compared for each range of item levels", () => {
    const endings = learnEndingValues(market(CLOTH, 80_000), HOUSES).endings();
    const shadow = endings.find(({ suffix }) => suffix === "of Shadow Wrath")!;
    const [all, low, , , forties] = shadow.levels;
    expect(low).toBeNull();
    expect(forties).toEqual(all!);
    expect(all).toMatchObject({ sold: 40, sellRate: 0.5, price: 80_000 });
    expect(all!.factor).toBeGreaterThan(2);
  });
});

describe("gear flips", () => {
  const value = { price: 80_000, factor: 6, sellRate: 0.3, own: 0, similar: 40 };
  const listed = (itemId: number, bonus: number, ...prices: number[]) => ({ itemId, bonusLists: [bonus], listings: prices.map((price, id): StoredRealmListing => [String(id), price, 1, null, "LONG"]) });

  test("the cheapest listing sells for its worth, or for the next cheapest price", () => {
    expect(pickGearFlips([listed(940, SHADOW, 90_000, 30_000)], () => value)).toMatchObject([
      { suffix: "of Shadow Wrath", buyPrice: 30_000, sellPrice: 80_000, worth: 80_000, competing: 1, profit: 46_000 }]);
    expect(pickGearFlips([listed(940, SHADOW, 50_000, 30_000)], () => value)).toMatchObject([{ sellPrice: 50_000, profit: 17_500 }]);
  });

  test("a guess without enough sales behind it, or a version that rarely sells, is not a flip", () => {
    const flips = (change: Partial<typeof value>) => pickGearFlips([listed(940, SHADOW, 30_000)], () => ({ ...value, ...change }));
    expect(flips({})).toHaveLength(1);
    expect(flips({ similar: 5 })).toEqual([]);
    expect(flips({ sellRate: 0.05 })).toEqual([]);
    expect(flips({ price: 35_000 })).toEqual([]);
  });

  test("items without an ending need sales of their own", () => {
    const flips = (own: number) => pickGearFlips([listed(940, 0, 30_000)], () => ({ ...value, own, similar: 0 }));
    expect(flips(2)).toEqual([]);
    expect(flips(3)).toMatchObject([{ suffix: null, factor: null, own: 3 }]);
  });
});
