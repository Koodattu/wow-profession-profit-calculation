import { expect, test } from "vitest";
import { nextReset, resetsBetween } from "./server-time";

test("the weekly reset is Wednesday 05:00 on EU realms in winter and summer", () => {
  expect(nextReset(new Date("2026-12-27T17:00:00Z")).toISOString()).toBe("2026-12-30T04:00:00.000Z");
  expect(nextReset(new Date("2026-07-14T17:00:00Z")).toISOString()).toBe("2026-07-15T03:00:00.000Z");
});

test("a reset that just happened is followed by the next week", () => {
  expect(nextReset(new Date("2026-12-30T04:00:00Z")).toISOString()).toBe("2027-01-06T04:00:00.000Z");
  expect(nextReset(new Date("2026-12-30T03:59:00Z")).toISOString()).toBe("2026-12-30T04:00:00.000Z");
});

test("resets stay on Wednesday across a clock change", () => {
  const resets = resetsBetween(Date.parse("2026-10-20T00:00:00Z"), Date.parse("2026-11-05T00:00:00Z"));
  expect(resets.map((time) => new Date(time).toISOString())).toEqual(["2026-10-21T03:00:00.000Z", "2026-10-28T04:00:00.000Z", "2026-11-04T04:00:00.000Z"]);
});
