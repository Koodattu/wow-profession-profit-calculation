import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// Static game metadata that auctions and the profession catalog lack. Bundled
// so browsing never depends on an upstream request.
export interface ItemCatalogFile {
  metadata: { schemaVersion: 1; retrievedAt: string; sources: Array<{ url: string; sha256: string }>; attribution: string };
  icons: string[];
  // [icon index, quality, class, subclass, vendor sell price in copper]
  items: Record<string, [number, number, number, number, number]>;
  // Battle pet species: [icon index, name]
  pets: Record<string, [number, string]>;
}

export interface CatalogItem {
  icon: string;
  quality: number;
  classId: number;
  subclassId: number;
  vendorSell: number;
}

const file: ItemCatalogFile = JSON.parse(gunzipSync(readFileSync(new URL("../data/item-catalog.json.gz", import.meta.url))).toString());

export function catalogItem(id: number): CatalogItem | null {
  const row = file.items[id];
  if (!row) return null;
  return { icon: file.icons[row[0]]!, quality: row[1], classId: row[2], subclassId: row[3], vendorSell: row[4] };
}

function catalogPet(speciesId: number): { icon: string; name: string } | null {
  const row = file.pets[speciesId];
  return row ? { icon: file.icons[row[0]]!, name: row[1] } : null;
}

export interface PetVersion { name: string; icon: string; level: number | null; quality: number | null }

/** The battle pet inside a Pet Cage listing, or null for every other item. */
export function petVersion(variant: { petSpeciesId: number | null; petLevel: number | null; petQualityId: number | null }): PetVersion | null {
  const pet = variant.petSpeciesId === null ? null : catalogPet(variant.petSpeciesId);
  return pet && { ...pet, level: variant.petLevel, quality: variant.petQualityId };
}

/** Several species can share one name. */
export function petSpeciesIds(name: string): number[] {
  const wanted = name.trim().toLowerCase();
  return Object.entries(file.pets).filter(([, pet]) => pet[1].toLowerCase() === wanted).map(([id]) => Number(id));
}
