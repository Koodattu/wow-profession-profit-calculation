import { expect, test } from "vitest";
import { buyOrder } from "./depth";
import { concentrationCost } from "./concentration";

const levels: [number, number][] = [[100, 5], [110, 10], [300, 2]];

test("an order takes the cheapest listings first", () => {
  expect(buyOrder({ levels }, 8)).toEqual({ units: 8, total: 830, highest: 110 });
  expect(buyOrder({ levels }, 50)).toEqual({ units: 17, total: 2_200, highest: 300 });
  expect(buyOrder({ levels: [] }, 3)).toEqual({ units: 0, total: 0, highest: 0 });
});

test("nobody pays more than the vendor asks", () => {
  expect(buyOrder({ levels }, 20, 105)).toEqual({ units: 20, total: 5 * 100 + 15 * 105, highest: 105 });
});

test("concentration follows the lines between the game's points", () => {
  const recipe = { difficulty: 400, costs: [{ skill: 0, points: 200 }, { skill: 0.5, points: 100 }, { skill: 0.9999, points: 80 }, { skill: 1, points: 0 }] };
  expect(concentrationCost(recipe, 0)).toBe(200);
  expect(concentrationCost(recipe, 100)).toBe(150);
  expect(concentrationCost(recipe, 200)).toBe(100);
  expect(concentrationCost(recipe, 399.96)).toBe(80);
  expect(concentrationCost(recipe, 900)).toBe(0);
});
