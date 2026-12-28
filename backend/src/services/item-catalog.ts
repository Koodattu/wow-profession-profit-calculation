import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { game } from "../config/game";

// Static game metadata that auctions and the profession catalog lack. Bundled
// so browsing never depends on an upstream request.
export interface ItemCatalogFile {
  metadata: { schemaVersion: 1; retrievedAt: string; sources: Array<{ url: string; sha256: string }>; attribution: string };
  icons: string[];
  // [icon index, quality, class, subclass, vendor sell price in copper]
  items: Record<string, [number, number, number, number, number]>;
  // Battle pet species: [icon index, name]
  pets: Record<string, [number, string]>;
  // WoW Forever only: Blizzard's item service lacks many of its items, so the
  // catalog carries what the site otherwise reads from there.
  forever?: {
    names: Record<string, string>;
    // Copper asked by vendors that sell the item.
    vendorBuy: Record<string, number>;
    // [item level, inventory type] of gear
    gear: Record<string, [number, number]>;
    // Item bonus ID: "of the Bear"
    suffixes: Record<string, string>;
    classes: Record<string, { name: string; subclasses: Record<string, string> }>;
    slots: Record<string, string>;
  };
}

export interface CatalogItem {
  icon: string;
  quality: number;
  classId: number;
  subclassId: number;
  vendorSell: number;
}

const fileName = game.id === "forever" ? "forever-item-catalog.json.gz" : "item-catalog.json.gz";
const file: ItemCatalogFile = JSON.parse(gunzipSync(readFileSync(new URL(`../data/${fileName}`, import.meta.url))).toString());

export function catalogItem(id: number): CatalogItem | null {
  const row = file.items[id];
  if (!row) return null;
  return { icon: file.icons[row[0]]!, quality: row[1], classId: row[2], subclassId: row[3], vendorSell: row[4] };
}

export interface CatalogMetadata {
  name: string;
  itemQuality: number;
  itemClass: string | null;
  itemSubclass: string | null;
  inventoryType: string | null;
}

/** Item details that need no request to Blizzard. Only the Forever catalog has them. */
export function catalogMetadata(id: number): CatalogMetadata | null {
  const row = file.items[id];
  const name = file.forever?.names[id];
  if (!row || !name) return null;
  const { classes, slots, gear } = file.forever!;
  return {
    name, itemQuality: row[1],
    itemClass: classes[row[2]]?.name ?? null,
    itemSubclass: classes[row[2]]?.subclasses[row[3]] ?? null,
    inventoryType: slots[gear[id]?.[1] ?? 0] ?? null,
  };
}

/** What a vendor asks for one, or null when no vendor sells it. */
export function vendorBuyPrice(id: number): number | null {
  return file.forever?.vendorBuy[id] ?? null;
}

/** Item level and random suffix of a Forever listing. */
export function foreverGear(itemId: number, bonusLists: number[]): { itemLevel: number | null; suffix: string | null } {
  const names = bonusLists.flatMap((bonus) => file.forever?.suffixes[bonus] ?? []);
  return { itemLevel: file.forever?.gear[itemId]?.[0] ?? null, suffix: names.length ? names.join(" ") : null };
}

export interface GearTraits { level: number; slot: number; classId: number; subclassId: number }

/** Inventory types that hold the same kind of item: robes and chests, shields and off-hands, guns and bows. */
const SAME_SLOT: Record<number, number> = { 20: 5, 22: 14, 26: 15 };

/** What decides the strength of a random suffix on a piece of Forever gear. */
export function gearTraits(itemId: number): GearTraits | null {
  const row = file.items[itemId];
  const gear = file.forever?.gear[itemId];
  return row && gear ? { level: gear[0], slot: SAME_SLOT[gear[1]] ?? gear[1], classId: row[2], subclassId: row[3] } : null;
}

/** Bonus ID of the random suffix, which decides what a piece of Forever gear is worth. 0 without one. */
export function suffixBonus(bonusLists: number[]): number {
  return bonusLists.find((bonus) => file.forever?.suffixes[bonus] !== undefined) ?? 0;
}

export const suffixName = (bonus: number): string | null => file.forever?.suffixes[bonus] ?? null;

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
