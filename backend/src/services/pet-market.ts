import { sql } from "drizzle-orm";
import { db } from "../db";
import { petVersion } from "./item-catalog";

export const PET_CAGE_ITEM_ID = 82_800;

export interface ListedPet {
  name: string;
  icon: string;
  /** Best quality on sale. */
  quality: number | null;
  /** Median of the lowest price on every realm that sells the pet. */
  usual: number;
  listed: number;
  realms: number;
  /** Lowest price by connected realm. */
  prices: Map<number, number>;
}

async function loadPets(regionId: string): Promise<ListedPet[]> {
  const rows = await db.execute<{ species: number; realm: number; quality: number | null; price: string; listed: number }>(sql`
    SELECT variant.pet_species_id AS species, latest.connected_realm_id AS realm, max(variant.pet_quality_id) AS quality,
      min(latest.min_buyout)::text AS price, sum(latest.total_quantity)::int AS listed
    FROM realm_latest latest JOIN realm_variants variant ON variant.id = latest.variant_id
    WHERE latest.region_id = ${regionId} AND latest.item_id = ${PET_CAGE_ITEM_ID} AND variant.pet_species_id IS NOT NULL
    GROUP BY variant.pet_species_id, latest.connected_realm_id
  `);
  // Several species can share one name, and players only see the name.
  const pets = new Map<string, Omit<ListedPet, "usual" | "realms">>();
  for (const row of rows) {
    const found = petVersion({ petSpeciesId: row.species, petLevel: null, petQualityId: row.quality });
    if (!found) continue;
    let pet = pets.get(found.name);
    if (!pet) pets.set(found.name, pet = { name: found.name, icon: found.icon, quality: row.quality, listed: 0, prices: new Map() });
    pet.quality = Math.max(pet.quality ?? 0, row.quality ?? 0);
    pet.listed += row.listed;
    pet.prices.set(row.realm, Math.min(Number(row.price), pet.prices.get(row.realm) ?? Infinity));
  }
  return [...pets.values()].map((pet) => {
    const prices = [...pet.prices.values()].sort((a, b) => a - b);
    return { ...pet, usual: prices[Math.floor(prices.length / 2)]!, realms: prices.length };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

const cache = new Map<string, { key: string; pets: Promise<ListedPet[]> }>();

/** Every battle pet on sale. All of them share one item, so its own price says nothing. */
export function getListedPets(regionId: string, observationKey: string): Promise<ListedPet[]> {
  let entry = cache.get(regionId);
  if (entry?.key !== observationKey) {
    entry = { key: observationKey, pets: loadPets(regionId) };
    cache.set(regionId, entry);
    entry.pets.catch(() => cache.delete(regionId));
  }
  return entry!.pets;
}
