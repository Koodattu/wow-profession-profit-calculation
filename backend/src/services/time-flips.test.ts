import { describe, expect, test } from "bun:test";
import { testHours } from "./time-flips";

const DAYS = 14;
const market = (price: (hour: number, day: number) => number) =>
  Float64Array.from({ length: DAYS * 24 }, (_, i) => price(i % 24, Math.floor(i / 24)));

describe("time-of-day flips", () => {
  test("find the cheap and the dear hours of a steady daily rhythm", () => {
    // 80 between 04:00 and 08:00, 120 between 18:00 and 22:00, otherwise 100.
    const flip = testHours(market((hour) => (hour >= 4 && hour < 8 ? 8_000 : hour >= 18 && hour < 22 ? 12_000 : 10_000)))!;
    expect(flip.buyHour).toBeWithin(4, 8);
    expect(flip.sellHour).toBeWithin(18, 22);
    // 12,000 sells for 11,400 after the cut.
    expect(flip).toMatchObject({ buyPrice: 8_000, sellPrice: 12_000, profitPerUnit: 3_400, wins: flip.days });
    expect(flip.roi).toBeCloseTo(0.425);
    expect(flip.days).toBeGreaterThanOrEqual(12);
  });

  test("overnight holds sell the next day", () => {
    const flip = testHours(market((hour) => (hour >= 20 && hour < 23 ? 8_000 : hour >= 7 && hour < 10 ? 12_000 : 10_000)))!;
    expect(flip.buyHour).toBeWithin(20, 23);
    expect(flip.sellHour).toBeWithin(7, 10);
    expect(flip.wins).toBe(flip.days);
  });

  test("a difference the cut would eat is not a flip", () => {
    expect(testHours(market((hour) => (hour < 12 ? 10_000 : 10_600)))).toBeNull();
  });

  test("a rhythm that swaps from day to day fails on the days it was not chosen from", () => {
    expect(testHours(market((hour, day) => ((hour < 12) === (day % 2 === 0) ? 8_000 : 12_000)))).toBeNull();
  });

  test("hours that were never recorded say nothing", () => {
    expect(testHours(market((hour) => (hour < 6 ? NaN : 10_000)))).toBeNull();
  });
});
