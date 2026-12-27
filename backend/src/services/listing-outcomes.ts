import { game } from "../config/game";

// Blizzard publishes what is listed, never what was sold. Each listing keeps its
// ID for life, so comparing two hours shows which ones ended, and how.

const HOUR_MS = 3_600_000;
/** How far a posting time worked out from an ID may be off. */
const TOLERANCE_MS = 10 * 60_000;

/** Time left that each band stands for, in hours. */
const BANDS: Record<string, readonly [number, number]> = { SHORT: [0, 0.5], MEDIUM: [0.5, 2], LONG: [2, 12], VERY_LONG: [12, 48] };

export interface Listing {
  id: number;
  itemId: number;
  /** Outcomes are counted per item and version. 0 when versions are not told apart. */
  version: number;
  /** Exact variant. Only listings of the same variant compete with each other. */
  variant: string;
  /** Copper for one unit. */
  price: number;
  quantity: number;
  timeLeft: string | null;
}

export interface Outcome {
  itemId: number;
  version: number;
  sold: number;
  expired: number;
  cancelled: number;
  /** Copper paid for the sold units. */
  soldValue: number;
  /** Listed hours of the sold units added up, and the units whose age was known. */
  soldHours: number;
  soldAged: number;
}

/**
 * Listing IDs only grow and are shared by every auction house of a game region,
 * so the newest ID of each observation says when any other listing was posted.
 */
export class AuctionClock {
  constructor(private readonly points: ReadonlyArray<{ time: number; newestId: number }>) {}

  /** When a listing was posted, or null when it is older than the record. */
  timeOf(id: number): number | null {
    const { points } = this;
    if (points.length < 2 || id < points[0]!.newestId) return null;
    let after = points.findIndex((point) => point.newestId >= id);
    // Another feed can be slightly newer than the last recorded one.
    if (after < 0) after = points.length - 1;
    const [from, to] = [points[Math.max(0, after - 1)]!, points[Math.max(1, after)]!];
    return from.time + (id - from.newestId) / (to.newestId - from.newestId) * (to.time - from.time);
  }
}

type Ending = "early" | "expired" | "unknown";

/** Whether a listing that is gone could have run out of time between two observations. */
export function endingOf(
  listing: Pick<Listing, "id" | "timeLeft">, seenAt: number, goneAt: number, clock: AuctionClock, durations: readonly number[] = game.listingHours,
): Ending {
  const band = BANDS[listing.timeLeft ?? ""];
  if (!band) return "unknown";
  const postedAt = clock.timeOf(listing.id);
  if (postedAt !== null) {
    const expiries = durations.map((hours) => postedAt + hours * HOUR_MS).filter((expiry) =>
      expiry - seenAt >= band[0] * HOUR_MS - TOLERANCE_MS && expiry - seenAt <= band[1] * HOUR_MS + TOLERANCE_MS);
    if (expiries.length) return Math.min(...expiries) <= goneAt + TOLERANCE_MS ? "expired" : "early";
  }
  const gap = goneAt - seenAt;
  return band[0] * HOUR_MS > gap ? "early" : band[1] * HOUR_MS <= gap ? "expired" : "unknown";
}

const rivalKey = (listing: Listing) => `${listing.itemId}:${listing.variant}`;

/**
 * What happened to the listings of the previous observation.
 *
 * A listing that ended before its time was bought or cancelled. Buyers take the
 * cheapest first, so one that left while a cheaper one stayed was cancelled.
 * With `reposts`, so was one that came straight back for the same price or less.
 */
export function compareListings(
  previous: readonly Listing[], current: readonly Listing[], seenAt: number, goneAt: number, clock: AuctionClock,
  { reposts = false, durations }: { reposts?: boolean; durations?: readonly number[] } = {},
): Outcome[] {
  const now = new Map(current.map((listing) => [listing.id, listing]));
  const known = new Set<number>();
  const cheapestLeft = new Map<string, number>();
  for (const listing of previous) {
    known.add(listing.id);
    if (!now.has(listing.id)) continue;
    const key = rivalKey(listing);
    cheapestLeft.set(key, Math.min(listing.price, cheapestLeft.get(key) ?? Infinity));
  }
  const posted = new Map<string, number[]>();
  for (const listing of reposts ? current : []) {
    if (known.has(listing.id)) continue;
    const key = `${rivalKey(listing)}:${listing.quantity}`;
    const prices = posted.get(key);
    if (prices) prices.push(listing.price);
    else posted.set(key, [listing.price]);
  }

  const outcomes = new Map<string, Outcome>();
  for (const listing of previous) {
    const after = now.get(listing.id);
    const gone = listing.quantity - (after?.quantity ?? 0);
    if (gone <= 0) continue;
    const key = rivalKey(listing);
    let result: "sold" | "expired" | "cancelled" = "sold";
    // A listing that is still there with fewer units can only have been bought from.
    if (!after) {
      const ending = endingOf(listing, seenAt, goneAt, clock, durations);
      if (ending === "unknown") continue;
      if (ending === "expired") result = "expired";
      else if ((cheapestLeft.get(key) ?? Infinity) < listing.price) result = "cancelled";
      else {
        const prices = posted.get(`${key}:${listing.quantity}`);
        const repost = prices?.findIndex((price) => price <= listing.price) ?? -1;
        if (repost >= 0) {
          prices!.splice(repost, 1);
          result = "cancelled";
        }
      }
    }
    const outcomeKey = `${listing.itemId}:${listing.version}`;
    let outcome = outcomes.get(outcomeKey);
    if (!outcome) {
      outcomes.set(outcomeKey, outcome = { itemId: listing.itemId, version: listing.version, sold: 0, expired: 0, cancelled: 0, soldValue: 0, soldHours: 0, soldAged: 0 });
    }
    outcome[result] += gone;
    if (result === "sold") {
      outcome.soldValue += gone * listing.price;
      const postedAt = clock.timeOf(listing.id);
      if (postedAt !== null) {
        outcome.soldAged += gone;
        // Somewhere between the two observations.
        outcome.soldHours += gone * Math.max(0, (seenAt + goneAt) / 2 - postedAt) / HOUR_MS;
      }
    }
  }
  return [...outcomes.values()];
}
