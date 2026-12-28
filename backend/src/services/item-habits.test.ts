import { expect, test } from "bun:test";
import { steadyHabit } from "./item-habits";

const week = (cycle: number, values: number[]) => values.map((value, slot) => ({ cycle, slot, value }));
const cheapTuesday = [0, -0.1, 0, 0, 0, 0.1, 0];

test("a pattern that every other week repeats is a habit", () => {
  const habit = steadyHabit([0, 1, 2, 3].flatMap((cycle) => week(cycle, cheapTuesday)), 7)!;
  expect([habit.low, habit.high]).toEqual([1, 5]);
  expect(habit.gap).toBeCloseTo(0.2214, 4); // e^0.2 - 1
});

test("a pattern of only some weeks is luck", () => {
  const cells = [0, 1, 2, 3].flatMap((cycle) => week(cycle, cycle % 2 ? cheapTuesday.toReversed() : cheapTuesday));
  expect(steadyHabit(cells, 7)).toBeNull();
});

test("small differences and missing weekdays say nothing", () => {
  expect(steadyHabit([0, 1].flatMap((cycle) => week(cycle, cheapTuesday.map((value) => value / 10))), 7)).toBeNull();
  expect(steadyHabit([0, 1].flatMap((cycle) => week(cycle, cheapTuesday.slice(0, 5))), 7)).toBeNull();
});
