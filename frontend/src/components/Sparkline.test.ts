import { expect, test } from "vitest";
import { condense, usualRange } from "./Sparkline";

test("a long series keeps its shape without its spikes, and stretches without data stay empty", () => {
  expect(condense([10, 900, 11, 20, 21, 22, null, null, null], 3)).toEqual([11, 21, null]);
  expect(condense([1, null, 3], 60)).toEqual([1, null, 3]);
});

test("the usual range leaves out the rarest prices on both ends", () => {
  const prices = [1, ...Array.from({ length: 98 }, (_, index) => 100 + index), 5_000];
  expect(usualRange(prices)).toEqual({ low: 103, high: 194 });
});
