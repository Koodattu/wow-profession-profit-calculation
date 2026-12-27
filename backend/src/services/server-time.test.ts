import { expect, test } from "bun:test";
import { serverHourOfWeek, weekdayOf } from "./server-time";

const WEDNESDAY = 2;

test("the weekly reset falls on Wednesday 05:00 server time in winter and in summer", () => {
  expect(serverHourOfWeek(new Date("2026-12-30T04:00:00Z"))).toBe(WEDNESDAY * 24 + 5);
  expect(serverHourOfWeek(new Date("2026-07-01T03:00:00Z"))).toBe(WEDNESDAY * 24 + 5);
});

test("a week starts on Monday at midnight server time, not UTC", () => {
  expect(serverHourOfWeek(new Date("2026-12-27T23:00:00Z"))).toBe(0);
  expect(serverHourOfWeek(new Date("2026-12-27T22:59:00Z"))).toBe(167);
  expect(weekdayOf("2026-12-28")).toBe(0);
  expect(weekdayOf("2026-12-27")).toBe(6);
});
