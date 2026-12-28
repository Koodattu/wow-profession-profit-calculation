import { and, eq, lt, sql } from "drizzle-orm";
import { gunzipSync, gzipSync } from "node:zlib";
import { game } from "../config/game";
import { db } from "../db";
import { auctionClock, commodityListings, listingOutcomes, type StoredRealmListing } from "../db/schema";
import { suffixBonus } from "./item-catalog";
import { AuctionClock, compareListings, type Listing, type Outcome } from "./listing-outcomes";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const DAY_MS = 86_400_000;
/** The longest listing runs 48 hours. */
const CLOCK_DAYS = 3;
/** After a longer gap too much happened unseen to say how a listing ended. */
const MAX_GAP_MS = 12 * 3_600_000;
/** Sell rates look back two weeks. */
const OUTCOME_DAYS = 16;

const newest = (listings: readonly Listing[]) => listings.reduce((id, listing) => Math.max(id, listing.id), 0);

async function readClock(regionId: string): Promise<AuctionClock> {
  const points = await db.select().from(auctionClock).where(eq(auctionClock.regionId, regionId)).orderBy(auctionClock.observedAt);
  return new AuctionClock(points.map((point) => ({ time: point.observedAt.getTime(), newestId: point.newestId })));
}

// Every realm refresh of a cycle adds to the same items, so they are written once at its end.
const pending = new Map<string, Map<string, Outcome & { day: string }>>();

function record(regionId: string, goneAt: number, outcomes: Outcome[]) {
  const day = new Date(goneAt).toISOString().slice(0, 10);
  let region = pending.get(regionId);
  if (!region) pending.set(regionId, region = new Map());
  for (const outcome of outcomes) {
    const key = `${day}:${outcome.itemId}:${outcome.version}`;
    const total = region.get(key);
    if (!total) {
      region.set(key, { ...outcome, day });
      continue;
    }
    total.sold += outcome.sold;
    total.expired += outcome.expired;
    total.cancelled += outcome.cancelled;
    total.soldValue += outcome.soldValue;
    total.soldHours += outcome.soldHours;
    total.soldAged += outcome.soldAged;
  }
}

export type StoredCommodity = [id: number, itemId: number, price: number, quantity: number, timeLeft: string | null];

const commodity = ([id, itemId, price, quantity, timeLeft]: StoredCommodity): Listing =>
  ({ id, itemId, version: 0, variant: "", price, quantity, timeLeft });

export interface CommodityListingInput { id?: number; item: { id: number }; unit_price: number; quantity: number; time_left?: string }

/** Keeps the new commodity listings and returns the step that compares them with the previous ones. */
export async function replaceCommodityListings(
  tx: Transaction, regionId: string, observedAt: Date, auctions: readonly CommodityListingInput[],
): Promise<() => Promise<void>> {
  const stored = auctions.flatMap((auction): StoredCommodity[] => Number.isSafeInteger(auction.id) && auction.id! > 0
    ? [[auction.id!, auction.item.id, auction.unit_price, auction.quantity, auction.time_left ?? null]] : []);
  if (!stored.length) return async () => {};
  const current = stored.map(commodity);
  const newestId = newest(current);
  const [last] = await tx.select({ id: sql<number | null>`max(${auctionClock.newestId})::float8` }).from(auctionClock).where(eq(auctionClock.regionId, regionId));
  // Blizzard sometimes serves the same hour twice. That is not a new observation.
  if (last?.id && newestId <= last.id) return async () => {};
  const [previous] = await tx.select().from(commodityListings).where(eq(commodityListings.regionId, regionId));
  const listings = gzipSync(JSON.stringify(stored), { level: 3 });
  await tx.insert(commodityListings).values({ regionId, observedAt, listings })
    .onConflictDoUpdate({ target: commodityListings.regionId, set: { observedAt, listings } });
  await tx.insert(auctionClock).values({ regionId, observedAt, newestId });
  await tx.delete(auctionClock).where(and(eq(auctionClock.regionId, regionId), lt(auctionClock.observedAt, new Date(observedAt.getTime() - CLOCK_DAYS * DAY_MS))));
  if (!previous || observedAt.getTime() - previous.observedAt.getTime() > MAX_GAP_MS) return async () => {};
  return async () => {
    const before = (JSON.parse(gunzipSync(previous.listings).toString()) as StoredCommodity[]).map(commodity);
    const goneAt = observedAt.getTime();
    record(regionId, goneAt, compareListings(before, current, previous.observedAt.getTime(), goneAt, await readClock(regionId)));
  };
}

export interface RealmListingGroup {
  itemId: number;
  variantKey: string;
  bonusLists: number[];
  listings: ReadonlyArray<{ id: string; buyout: number; quantity: number; timeLeft: string | null }> | null;
}

const realmListings = (group: RealmListingGroup): Listing[] => {
  const version = suffixBonus(group.bonusLists);
  return (group.listings ?? []).map((listing) => ({
    id: Number(listing.id), itemId: group.itemId, version, variant: group.variantKey,
    price: Math.round(listing.buyout / listing.quantity), quantity: listing.quantity, timeLeft: listing.timeLeft,
  }));
};

/** The listings a realm refresh is about to replace. */
export async function readRealmListings(tx: Transaction, regionId: string, connectedRealmId: number): Promise<RealmListingGroup[]> {
  const rows = await tx.execute<{ item_id: number; variant_key: string; bonus_lists: number[]; listings: StoredRealmListing[] | null }>(sql`
    SELECT latest.item_id, variant.variant_key, variant.bonus_lists, latest.listings
    FROM realm_latest latest JOIN realm_variants variant ON variant.id = latest.variant_id
    WHERE latest.region_id = ${regionId} AND latest.connected_realm_id = ${connectedRealmId}
  `);
  return Array.from(rows, (row) => ({
    itemId: row.item_id, variantKey: row.variant_key, bonusLists: row.bonus_lists,
    listings: row.listings?.map(([id, buyout, quantity, , timeLeft]) => ({ id, buyout, quantity, timeLeft })) ?? null,
  }));
}

export async function recordRealmOutcomes(regionId: string, before: RealmListingGroup[], after: RealmListingGroup[]): Promise<void> {
  const previous = before.flatMap(realmListings);
  const current = after.flatMap(realmListings);
  if (!previous.length || !current.length) return;
  const clock = await readClock(regionId);
  // Realms are published at different minutes. Their newest listing tells when.
  const seenAt = clock.timeOf(newest(previous));
  const goneAt = clock.timeOf(newest(current));
  if (seenAt === null || goneAt === null || goneAt <= seenAt || goneAt - seenAt > MAX_GAP_MS) return;
  record(regionId, goneAt, compareListings(previous, current, seenAt, goneAt, clock, { reposts: game.sellersRepost }));
}

export async function saveOutcomes(regionId: string): Promise<void> {
  const rows = [...pending.get(regionId)?.values() ?? []];
  if (!rows.length) return;
  await db.transaction(async (tx) => {
    for (let offset = 0; offset < rows.length; offset += 1_000) {
      await tx.insert(listingOutcomes).values(rows.slice(offset, offset + 1_000).map((row) => ({ ...row, regionId })))
        .onConflictDoUpdate({
          target: [listingOutcomes.regionId, listingOutcomes.day, listingOutcomes.itemId, listingOutcomes.version],
          set: Object.fromEntries((["sold", "expired", "cancelled", "soldValue", "soldHours", "soldAged"] as const)
            .map((key) => [key, sql`${listingOutcomes[key]} + excluded.${sql.identifier(listingOutcomes[key].name)}`])),
        });
    }
    await tx.delete(listingOutcomes).where(and(eq(listingOutcomes.regionId, regionId),
      lt(listingOutcomes.day, new Date(Date.now() - OUTCOME_DAYS * DAY_MS).toISOString().slice(0, 10))));
  });
  pending.delete(regionId);
}
