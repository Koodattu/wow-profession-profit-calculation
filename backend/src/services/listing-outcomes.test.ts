import { describe, expect, test } from "bun:test";
import { AuctionClock, compareListings, endingOf, type Listing } from "./listing-outcomes";

const HOUR = 3_600_000;
const DURATIONS = [2, 8, 24];
// A thousand listings are posted every hour, so ID 5,500 went up at 05:30.
const clock = new AuctionClock(Array.from({ length: 31 }, (_, hour) => ({ time: hour * HOUR, newestId: hour * 1_000 })));
const [seenAt, goneAt] = [29 * HOUR, 30 * HOUR];

const listing = (id: number, values: Partial<Listing> = {}): Listing =>
  ({ id, itemId: 1, version: 0, variant: "", price: 100, quantity: 10, timeLeft: "LONG", ...values });
const compare = (previous: Listing[], current: Listing[], reposts = false) => compareListings(previous, current, seenAt, goneAt, clock, { reposts, durations: DURATIONS });

test("the clock dates a listing between two observations and refuses older ones", () => {
  expect(clock.timeOf(5_500)).toBe(5.5 * HOUR);
  expect(clock.timeOf(30_500)).toBe(30.5 * HOUR);
  expect(new AuctionClock([{ time: 0, newestId: 100 }, { time: HOUR, newestId: 200 }]).timeOf(50)).toBeNull();
  expect(new AuctionClock([{ time: 0, newestId: 100 }]).timeOf(150)).toBeNull();
});

describe("a listing that is gone", () => {
  const ending = (id: number, timeLeft: string | null) => endingOf({ id, timeLeft }, seenAt, goneAt, clock, DURATIONS);

  test("expired when its time ran out between the observations", () => {
    // Posted 05:30 for 24 hours: over at 29:30.
    expect(ending(5_500, "SHORT")).toBe("expired");
    // Posted 21:40 for 8 hours, with 40 minutes left when last seen.
    expect(ending(21_667, "MEDIUM")).toBe("expired");
  });

  test("ended early when it had more time", () => {
    // Posted 28:30 for 2 hours: 90 minutes left, over at 30:30.
    expect(ending(28_500, "MEDIUM")).toBe("early");
    expect(ending(28_500, "VERY_LONG")).toBe("early");
  });

  test("stays unknown when its age is and an hour could have ended it", () => {
    const young = new AuctionClock([{ time: seenAt, newestId: 29_000 }, { time: goneAt, newestId: 30_000 }]);
    const unaged = (timeLeft: string | null) => endingOf({ id: 5, timeLeft }, seenAt, goneAt, young, DURATIONS);
    expect(["SHORT", "MEDIUM", "LONG", "VERY_LONG", null].map(unaged)).toEqual(["expired", "unknown", "early", "early", "unknown"]);
  });
});

describe("outcomes", () => {
  test("units bought from a listing that is still up are sales", () => {
    const [outcome] = compare([listing(28_000)], [listing(28_000, { quantity: 4 })]);
    // Posted 28:00 and sold around 29:30.
    expect(outcome).toEqual({ itemId: 1, version: 0, sold: 6, expired: 0, cancelled: 0, soldValue: 600, soldHours: 9, soldAged: 6 });
  });

  test("the cheapest listing sold, but one that left before a cheaper one was cancelled", () => {
    const [outcome] = compare(
      [listing(28_000, { price: 90 }), listing(28_100, { price: 100 }), listing(28_200, { price: 120, quantity: 3 })],
      [listing(28_100, { price: 100 })],
    );
    expect(outcome).toMatchObject({ sold: 10, soldValue: 900, cancelled: 3, expired: 0 });
  });

  test("other versions of an item are no competition, and are counted apart", () => {
    const outcomes = compare(
      [listing(28_000, { version: 7, variant: "bear", price: 50 }), listing(28_001, { version: 8, variant: "owl", price: 500 })],
      [listing(28_000, { version: 7, variant: "bear", price: 50 })],
    );
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ version: 8, sold: 10 });
  });

  test("where sellers repost, a listing that came back cheaper was cancelled and one that came back dearer was resold", () => {
    expect(compare([listing(28_000)], [listing(29_500, { price: 99 })], true)[0]).toMatchObject({ sold: 0, cancelled: 10 });
    expect(compare([listing(28_000)], [listing(29_500, { price: 150 })], true)[0]).toMatchObject({ sold: 10, cancelled: 0 });
    // Elsewhere a similar listing is somebody else's.
    expect(compare([listing(28_000)], [listing(29_500, { price: 99 })])[0]).toMatchObject({ sold: 10, cancelled: 0 });
  });

  test("one new listing explains only one cancellation", () => {
    expect(compare([listing(28_000), listing(28_001)], [listing(29_500)], true)[0]).toMatchObject({ sold: 10, cancelled: 10 });
  });

  test("expiry wins over a sale, and untouched listings say nothing", () => {
    expect(compare([listing(5_500, { timeLeft: "SHORT" })], [])[0]).toMatchObject({ sold: 0, expired: 10 });
    expect(compare([listing(28_000)], [listing(28_000), listing(29_500)])).toEqual([]);
  });
});
