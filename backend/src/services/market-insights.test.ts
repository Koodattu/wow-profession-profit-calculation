import { describe, expect, test } from "bun:test";
import { median, unitsMoved, type ItemStats, type MarketAnalytics } from "./market-analytics";
import { findDips, findSpikes, priceReversion, reversionRate, weekdayEffects } from "./market-insights";

const DAYS = 120;
const days = Array.from({ length: DAYS }, (_, index) => new Date(Date.UTC(2026, 7, 1 + index)).toISOString().slice(0, 10));

function stats(itemId: number, values: Partial<ItemStats> = {}): ItemStats {
  return { itemId, market: "commodity", price: 10_000, quantity: 1_000, numAuctions: 50, typical: 10_000, typical30: 10_000, change1d: 0, change7d: 0, change30d: 0, change90d: 0,
    deviation: 0, low30: 9_000, high30: 11_000, supplyChange: 0, movedPerDay: 500, turnover: 5_000_000, priceP10: 10_000, noise: 0.05, steady: true, spark: [], ...values };
}

function market(items: ItemStats[], daily: Record<number, number[]> = {}): MarketAnalytics {
  return { regionId: "eu", observedAt: new Date("2026-11-28T12:00:00Z"), days, commodityDays: [], expansionItems: new Set(items.map((item) => item.itemId)),
    stats: new Map(items.map((item) => [item.itemId, item])), daily: new Map(items.map((item) => [item.itemId, Float64Array.from(daily[item.itemId] ?? Array(DAYS).fill(10_000))])) };
}

describe("market statistics", () => {
  test("the median ignores missing values", () => {
    expect(median([5, NaN, 1, 3])).toBe(3);
    expect(median([1, 3])).toBe(2);
    expect(median([NaN])).toBeNaN();
  });

  test("units moved counts drops only and scales to a day", () => {
    expect(unitsMoved(Array.from({ length: 25 }, (_, hour) => 1_000 - hour * 10))).toBe(240);
    // Restocking is not a sale, and 12 observed steps stand for 24 hours.
    expect(unitsMoved([100, 90, 300, 290, 290, 290, 290, 290, 290, 290, 290, 290, 290])).toBe(40);
    expect(unitsMoved([100, 50, 20])).toBeNaN();
  });

  test("a block of listings that goes at once was not bought", () => {
    const quantities = Array.from({ length: 25 }, (_, hour) => 10_000 - hour * 10 - (hour >= 12 ? 5_000 : 0));
    // 23 hours of 10, and the hour that took 5,010 counts as three usual ones.
    expect(unitsMoved(quantities)).toBe(260);
  });
});

describe("dips", () => {
  test("count the auction cut and the depth of the supply", () => {
    const [dip] = findDips(market([stats(1, { priceP10: 8_000 })]));
    // 10,000 sells for 9,500 after the cut. A tenth of a day's 500 sales is 50 units.
    expect(dip).toMatchObject({ itemId: 1, buyPrice: 8_000, sellPrice: 10_000, profitPerUnit: 1_500, units: 50, profit: 75_000 });
  });

  test("a discount the cut would eat is not a deal", () => {
    expect(findDips(market([stats(1, { priceP10: 9_400 })]))).toEqual([]);
  });

  test("a price that was high only lately does not count as usual", () => {
    expect(findDips(market([stats(1, { priceP10: 8_000, typical: 20_000, typical30: 8_200 })]))).toEqual([]);
  });

  test("thin markets and gear are left out", () => {
    expect(findDips(market([stats(1, { priceP10: 1_000, steady: false }), stats(2, { priceP10: 1_000, market: "realm" })]))).toEqual([]);
  });
});

test("spikes need a price a fifth above usual and lead with the most gold at stake", () => {
  const found = findSpikes(market([stats(1, { deviation: 0.19 }), stats(2, { deviation: 0.3 }), stats(3, { deviation: 0.3, turnover: 9_000_000 })]));
  expect(found.map((spike) => spike.itemId)).toEqual([3, 2]);
});

describe("past results", () => {
  // Drops 40% for one day every ten days and recovers the next.
  const dipping = Array.from({ length: DAYS }, (_, day) => (day % 10 === 5 ? 6_000 : 10_000));

  test("dips that recover count as resold, ordinary days do not", () => {
    const { dips } = priceReversion(market([stats(1)], { 1: dipping }));
    expect(dips[0]).toMatchObject({ from: -1, to: -0.35, rate: 1, normalRate: 0 });
    expect(dips[0]!.cases).toBe(Math.floor((DAYS - 1 - 7 - 15) / 10) + 1);
    expect(dips[1]!.cases).toBe(0);
  });

  test("a long dip is one case a week, not one a day", () => {
    const fallen = Array.from({ length: DAYS }, (_, day) => (day < 40 ? 10_000 : 6_000));
    // The usual price follows after seven days, so this is a single case that never recovered.
    expect(priceReversion(market([stats(1)], { 1: fallen })).dips[0]).toMatchObject({ cases: 1, rate: 0 });
  });

  test("a rate needs at least 30 cases before it is shown", () => {
    expect(reversionRate(market([stats(1)], { 1: dipping }), -0.4)).toBeNull();
    const four = [1, 2, 3, 4].map((id) => stats(id));
    expect(reversionRate(market(four, { 1: dipping, 2: dipping, 3: dipping, 4: dipping }), -0.4)?.rate).toBe(1);
    expect(reversionRate(market(four), 0)).toBeNull(); // a normal price has no record
  });
});

describe("weekday pattern", () => {
  const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

  test("finds a steady Wednesday effect and marks it consistent", () => {
    const effects = weekdayEffects(days.map((day) => (weekday(day) === 3 ? 150 : 100)), days);
    // Against the geometric mean of its own week: 1.5 ^ (6/7).
    expect(effects[2]!.value).toBeCloseTo(1.5 ** (6 / 7) - 1, 10);
    expect(effects[2]!.consistent).toBe(true);
    expect(effects[0]!.value).toBeCloseTo(1.5 ** (-1 / 7) - 1, 10);
  });

  test("a pattern that flips halfway is not consistent", () => {
    const flipped = weekdayEffects(days.map((day, index) => (weekday(day) !== 3 ? 100 : index < 60 ? 150 : 66)), days);
    expect(flipped[2]!.consistent).toBe(false);
  });

  test("weeks with missing days are skipped instead of read as zero", () => {
    const gaps = weekdayEffects(days.map((day, index) => (index % 30 === 0 ? NaN : weekday(day) === 3 ? 150 : 100)), days);
    expect(gaps[2]!.value).toBeCloseTo(1.5 ** (6 / 7) - 1, 10);
  });
});
