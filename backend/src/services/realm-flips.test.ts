import { expect, test } from "bun:test";
import { sellChance, tradeBetween } from "./realm-flips";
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

test("trades between some realms never leave them", () => {
  expect(tradeBetween([1, 2, 3], new Map([[1, 500], [2, 100], [3, 300]]), 400)).toEqual({ buyRealmId: 2, buyPrice: 100, sellRealmId: 1, sellPrice: 400, competing: 500 });
  // Nobody lists it on realm 3, so the usual price holds there.
  expect(tradeBetween([1, 2, 3], new Map([[1, 150], [2, 100]]), 400)).toMatchObject({ buyRealmId: 2, sellRealmId: 3, competing: null });
  expect(tradeBetween([1], new Map([[1, 100]]), 400)).toBeNull();
  expect(tradeBetween([1, 2], undefined, 400)).toBeNull();
});
