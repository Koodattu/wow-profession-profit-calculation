import { describe, expect, test } from "bun:test";
import { forecastPrices, AHEAD, slotPrices, WEEK, weeklyRhythm, type PriceSeries } from "./price-forecast";

/** Repeatable noise between -1 and 1. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 1_073_741_824 - 1;
  };
}

/** Five weeks of prices that wander off and come back to 100. `pull` is the share of the gap closed per slot. */
function market(pull: number, count = 60): PriceSeries[] {
  const noise = random(7);
  return Array.from({ length: count }, (_, itemId) => {
    let gap = 0;
    return { itemId, group: "Herb", prices: Float64Array.from({ length: 5 * WEEK }, () => Math.log(100) + (gap = gap * (1 - pull) + noise() * 0.1)) };
  });
}

describe("price forecasts", () => {
  test("a price below its usual level is expected to come back, one at it to stay", () => {
    const series = market(0.05);
    series[0]!.prices[5 * WEEK - 1] = Math.log(60);
    series[1]!.prices[5 * WEEK - 1] = Math.log(100);
    const { forecasts, record } = forecastPrices(series, 0);
    const [cheap, usual] = [forecasts[0]!.changes, forecasts[1]!.changes];
    expect(cheap.at(-1)!).toBeGreaterThan(0.25);
    expect(cheap[0]!).toBeLessThan(cheap.at(-1)!);
    expect(Math.abs(usual.at(-1)!)).toBeLessThan(0.12);
    // Deeper dips were better bets.
    expect(record.length).toBeGreaterThan(1);
    expect(record.at(-1)!.rate).toBeGreaterThan(record[0]!.rate);
  });

  test("a market that never comes back teaches it to expect less", () => {
    const last = (pull: number) => {
      const series = market(pull);
      series[0]!.prices[5 * WEEK - 1] = series[0]!.prices[5 * WEEK - 2]! - 0.5;
      return forecastPrices(series, 0).forecasts[0]!.changes.at(-1)!;
    };
    expect(last(0)).toBeLessThan(last(0.1) / 2);
  });

  test("a few days of prices are not enough", () => {
    const series = market(0.05).map((item) => ({ ...item, prices: item.prices.slice(-40) }));
    expect(forecastPrices(series, 0)).toEqual({ forecasts: [], record: [] });
  });

  test("a rise every weekend shows in the week and in the forecast", () => {
    // Slot 0 is Monday 00:00, so the weekend is slots 40 to 55.
    const noise = random(3);
    const series = Array.from({ length: 40 }, (_, itemId) => ({ itemId, group: "Flask",
      prices: Float64Array.from({ length: 4 * WEEK + 33 }, (_, slot) => Math.log(100) + (slot % WEEK >= 40 ? 0.3 : 0) + noise() * 0.01) }));
    const week = weeklyRhythm(series, 0);
    expect(Math.min(...week.slice(40))).toBeGreaterThan(0.15);
    expect(Math.max(...week.slice(0, 40))).toBeLessThan(0);
    // The last price is from Friday 00:00. Twelve slots later it is Saturday noon.
    const { changes } = forecastPrices(series, 0).forecasts[0]!;
    expect(changes[AHEAD.indexOf(12)]!).toBeGreaterThan(changes[AHEAD.indexOf(4)]! + 0.1);
  });
});

test("a slot is the middle of its three hours", () => {
  expect(Array.from(slotPrices([100, 900, 110, NaN, 50, NaN]), Math.exp).map(Math.round)).toEqual([110, 50]);
});
