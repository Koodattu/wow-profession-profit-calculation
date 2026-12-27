import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../db";
import { marketObservations, realmLatest, realmVariants } from "../db/schema";
import { unpackRealmListings } from "./realm-variant-storage";
import { realmObservationJoin, realmObservedAt } from "./current-observation";
import { getGearData } from "./gear-data";
import { decodeGear } from "./gear-decoder";
import { petSpeciesIds, petVersion, type PetVersion } from "./item-catalog";

const PET_CAGE_ITEM_ID = 82_800;

/** Names of the battle pets currently for sale, for choosing one before loading its listings. */
export async function getListedPetNames() {
  const rows = await db.selectDistinct({ petSpeciesId: realmVariants.petSpeciesId }).from(realmLatest)
    .innerJoin(realmVariants, eq(realmLatest.variantId, realmVariants.id))
    .where(and(eq(realmLatest.regionId, "eu"), eq(realmLatest.itemId, PET_CAGE_ITEM_ID), isNotNull(realmVariants.petSpeciesId)));
  const names = rows.flatMap((row) => petVersion({ ...row, petLevel: null, petQualityId: null })?.name ?? []);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

/** Every version of an item on sale. `pet` narrows caged pets, which all share one item, to the pet with that name. */
export async function getGearVariants(itemId: number, pet?: string) {
  const rows = await db.select({
    key: realmVariants.variantKey, context: realmVariants.context, bonusLists: realmVariants.bonusLists, modifiers: realmVariants.modifiers,
    petSpeciesId: realmVariants.petSpeciesId, petLevel: realmVariants.petLevel, petQualityId: realmVariants.petQualityId,
    connectedRealmId: realmLatest.connectedRealmId, minBuyout: realmLatest.minBuyout,
    totalQuantity: realmLatest.totalQuantity, numAuctions: realmLatest.numAuctions, observedAt: realmObservedAt,
  }).from(realmLatest).innerJoin(realmVariants, eq(realmLatest.variantId, realmVariants.id))
    .leftJoin(marketObservations, realmObservationJoin).where(and(eq(realmLatest.regionId, "eu"), eq(realmLatest.itemId, itemId),
      pet === undefined ? undefined : inArray(realmVariants.petSpeciesId, petSpeciesIds(pet))));
  type Variant = ReturnType<typeof decodeGear> & {
    key: string; context: number | null; bonusLists: number[]; modifiers: { type: number; value: number }[]; pet: PetVersion | null;
    realms: { connectedRealmId: number; minBuyout: number; totalQuantity: number; numAuctions: number; observedAt: Date }[];
  };
  const variants = new Map<string, Variant>();
  const data = getGearData();
  for (const row of rows) {
    let variant = variants.get(row.key);
    if (!variant) {
      variant = { key: row.key, context: row.context, bonusLists: row.bonusLists, modifiers: row.modifiers, pet: petVersion(row),
        ...decodeGear({ itemId, ...row }, data), realms: [] };
      variants.set(row.key, variant);
    }
    variant.realms.push({ connectedRealmId: row.connectedRealmId, minBuyout: row.minBuyout, totalQuantity: row.totalQuantity,
      numAuctions: row.numAuctions, observedAt: row.observedAt });
  }
  return { dataVersion: data.metadata, variants: [...variants.values()].sort((a, b) => (b.itemLevel ?? -1) - (a.itemLevel ?? -1) || a.key.localeCompare(b.key)) };
}

export async function getGearListings(itemId: number, connectedRealmId: number, variantKey: string, page: number) {
  const [row] = await db.select({ listings: realmLatest.listings, observedAt: realmObservedAt }).from(realmLatest)
    .innerJoin(realmVariants, eq(realmLatest.variantId, realmVariants.id)).leftJoin(marketObservations, realmObservationJoin)
    .where(and(eq(realmLatest.regionId, "eu"), eq(realmLatest.itemId, itemId), eq(realmLatest.connectedRealmId, connectedRealmId), eq(realmVariants.variantKey, variantKey)))
    .limit(1);
  const listings = unpackRealmListings(row?.listings ?? []).sort((a, b) => {
    const delta = BigInt(a.buyout) * BigInt(b.quantity) - BigInt(b.buyout) * BigInt(a.quantity);
    return delta < 0n ? -1 : delta > 0n ? 1 : a.id.localeCompare(b.id);
  });
  const limit = 50;
  return { listings: listings.slice((page - 1) * limit, page * limit), total: listings.length, page, totalPages: Math.ceil(listings.length / limit),
    observedAt: row?.observedAt ?? null, detailsAvailable: row?.listings != null };
}
