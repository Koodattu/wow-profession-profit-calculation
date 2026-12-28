import { expect, test } from "bun:test";
import { sellChance } from "./realm-flips";
import type { Sales } from "./sales";

const sales = (sold: number, ended: number): Sales => ({ sold, ended, sellRate: null, soldPerDay: 0, price: null, hours: null });

test("the chance to sell needs a record, not one lucky sale", () => {
  const items = new Map([[1, sales(1, 1)], [2, sales(60, 90)], [3, sales(0, 500)]]);
  const chance = (id: number) => sellChance(id, { days: 5, items });
  expect(chance(2)).toBe(0.6);
  expect(chance(1)).toBeLessThan(0.1);
  expect([chance(3), chance(4)]).toEqual([0, 0]); // Nobody bought it, or nobody ever listed it.
});

test("without enough days of sales all items count alike", () => {
  expect(sellChance(1, { days: 1, items: new Map() })).toBe(1);
});
