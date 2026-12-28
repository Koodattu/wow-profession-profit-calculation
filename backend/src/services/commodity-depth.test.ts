import { expect, test } from "bun:test";
import { priceLevels } from "./commodity-depth";

test("listings at one price count together, cheapest first", () => {
  const levels = priceLevels([[1, 10, 500, 3, null], [2, 10, 200, 1, "LONG"], [3, 11, 7, 9, null], [4, 10, 500, 20, null]]);
  expect(levels.get(10)).toEqual([[200, 1], [500, 23]]);
  expect(levels.get(11)).toEqual([[7, 9]]);
});
