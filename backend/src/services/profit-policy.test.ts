import { describe, expect, test } from "bun:test";
import { calculateGrossProfit, calculateNetProfit } from "./profit-policy";

describe("gross profit policy", () => {
  test("calculates gross profit when all prices are available", () => {
    expect(calculateGrossProfit(15_000, 9_000)).toBe(6_000);
  });

  test("does not present missing reagent prices as zero cost", () => {
    expect(calculateGrossProfit(15_000, null)).toBeNull();
    expect(calculateGrossProfit(null, 9_000)).toBeNull();
  });
});

describe("net profit policy", () => {
  test("takes the 5% auction cut from the sale, not from the profit", () => {
    expect(calculateNetProfit(20_000, 9_000)).toBe(10_000);
    expect(calculateNetProfit(10_000, 9_800)).toBe(-300);
  });

  test("stays unknown while a price is missing", () => {
    expect(calculateNetProfit(15_000, null)).toBeNull();
    expect(calculateNetProfit(null, 9_000)).toBeNull();
  });
});
