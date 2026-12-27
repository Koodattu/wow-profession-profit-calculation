import { expect, test } from "vitest";
import { compactGold, formatPrice, moneyText } from "./money";

test("money shows at most two coins and drops silver above a thousand gold", () => {
  expect(moneyText(0)).toBe("0c");
  expect(moneyText(7)).toBe("7c");
  expect(moneyText(5_004)).toBe("50s 4c");
  expect(moneyText(10_000)).toBe("1g");
  expect(moneyText(8_999_700)).toBe("899g 97s");
  expect(moneyText(12_345_678)).toBe("1 234g");
  expect(moneyText(-25_000)).toBe("−2g 50s");
});

test("large totals are abbreviated in gold", () => {
  expect(compactGold(12_345_678_900)).toBe("1.2M");
  expect(compactGold(3_400_000_000)).toBe("340k");
});

test("listing prices keep their silver, and zero profit is a value", () => {
  expect(formatPrice(12_345_678)).toBe("1 234g 56s");
  expect(formatPrice(-10_000)).toBe("−1g");
  expect(formatPrice(0)).toBe("0c");
});
