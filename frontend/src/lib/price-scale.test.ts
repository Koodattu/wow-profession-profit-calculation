import { expect, test } from "vitest";
import { niceTicks, priceScale, supplyScale } from "./price-scale";

const series = (values: Array<number | null>) => values.map((price, index) => ({ timestamp: index, price }));
const steady = Array.from({ length: 100 }, (_, index) => 50_000 + (index % 5) * 1_000);

test("brief spikes are pinned with their true height and time, and stop setting the scale", () => {
  const values = [...steady];
  values.splice(40, 3, 900_000, 3_000_000, 1_200_000);
  values[43 + 2] = 1_500_000;
  values[70] = 2_000_000;
  const scale = priceScale(series(values), ["price"])!;
  expect(scale.top).toBeLessThan(60_000);
  expect(scale.bottom).toBeGreaterThan(45_000);
  expect(scale.peaks).toEqual([{ timestamp: 41, value: 3_000_000 }, { timestamp: 70, value: 2_000_000 }]);
});

test("a lasting price rise is a new level and keeps the full range", () => {
  const scale = priceScale(series([...steady.slice(0, 80), ...Array<number>(20).fill(500_000)]), ["price"])!;
  expect(scale.peaks).toEqual([]);
  expect(scale.top).toBeGreaterThan(500_000);
});

test("axis values are round and stay inside the range", () => {
  expect(niceTicks(823_000, 3_160_000)).toEqual([1_000_000, 1_500_000, 2_000_000, 2_500_000, 3_000_000]);
  expect(niceTicks(3, 9)).toEqual([4, 6, 8]);
  expect(niceTicks(5, 5)).toEqual([5]);
  expect(niceTicks(10_460, 10_720, 100)).toEqual([10_500, 10_600, 10_700]);
});

test("ordinary movement has nothing to pin, and gaps are ignored", () => {
  const scale = priceScale(series([50_000, null, 52_000, 51_000]), ["price"])!;
  expect(scale.peaks).toEqual([]);
  expect(scale.top).toBeGreaterThanOrEqual(52_000);
  expect(scale.bottom).toBeLessThanOrEqual(50_000);
  expect(priceScale(series([null, 50_000]), ["price"])).toBeNull();
});

test("the latest price stays inside the range even when it is a spike itself", () => {
  const scale = priceScale(series([...steady, 400_000]), ["price"])!;
  expect(scale.top).toBeGreaterThan(400_000);
});

test("supply counts up from zero to a round value above the tallest bar", () => {
  expect(supplyScale([120, 0, 3_400])).toEqual({ ticks: [0, 1_000, 2_000, 3_000, 4_000], top: 4_000 });
  expect(supplyScale([1, 2])).toEqual({ ticks: [0, 1, 2], top: 2 });
  expect(supplyScale([])).toEqual({ ticks: [0, 1], top: 1 });
});
