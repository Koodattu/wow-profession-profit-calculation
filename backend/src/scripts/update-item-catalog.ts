import { createHash } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import type { ItemCatalogFile } from "../services/item-catalog";
import { blizzardClient } from "../services/blizzard";
import { DEFAULT_REGION } from "../config/regions";
import { game } from "../config/game";

// `GAME=forever bun run update-item-catalog` writes the WoW Forever catalog.
const forever = game.id === "forever";

interface UpstreamItem {
  icon?: string; quality?: number; class: number; subclass: number; vendorSell?: number;
  vendorBuy?: number; itemLevel?: number; inventoryType?: number;
}

const sources: ItemCatalogFile["metadata"]["sources"] = [];
const icons = new Map<string, number>();
const items: ItemCatalogFile["items"] = {};
const pets: ItemCatalogFile["pets"] = {};
async function download<T>(file: string, minimum: number): Promise<Record<string, T>> {
  const url = `https://undermine.exchange/json/${forever ? "forever" : "mainline"}/${file}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Item catalog download failed: ${response.status} (${url})`);
  const body = await response.text();
  sources.push({ url, sha256: createHash("sha256").update(body).digest("hex") });
  const catalog: Record<string, T> = JSON.parse(body);
  if (Object.keys(catalog).length < minimum) throw new Error(`Incomplete catalog: ${file}`);
  return catalog;
}

/** Icon names become part of an image URL. */
function iconIndex(name: string | undefined): number | null {
  if (!name || !/^[a-z0-9_\-. ']+$/i.test(name)) return null;
  const icon = name.toLowerCase();
  if (!icons.has(icon)) icons.set(icon, icons.size);
  return icons.get(icon)!;
}

const catalogs = forever
  ? [await download<UpstreamItem>("items.unbound.json", 10_000)]
  : [await download<UpstreamItem>("items.bound.json", 300), await download<UpstreamItem>("items.unbound.json", 30_000)];
for (const catalog of catalogs) {
  for (const [id, item] of Object.entries(catalog)) {
    const icon = iconIndex(item.icon);
    if (icon !== null && /^[1-9]\d*$/.test(id)) items[id] = [icon, item.quality ?? 1, item.class, item.subclass, item.vendorSell ?? 0];
  }
}
if (!forever) {
  const petNames = await download<string>("battlepets.enus.json", 1_000);
  for (const [id, pet] of Object.entries(await download<{ icon?: string }>("battlepets.json", 1_000))) {
    const icon = iconIndex(pet.icon);
    if (icon !== null && petNames[id]) pets[id] = [icon, petNames[id]];
  }
}

/** Which item bonus adds which name suffix, from the game client. */
async function bonusSuffixes(): Promise<{ id: string; suffix: string }[]> {
  const SUFFIX_BONUS = "5";
  const read = async (path: string) => {
    const response = await fetch(`https://wago.tools/${path}`, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`Client data download failed: ${response.status} (${path})`);
    return response.text();
  };
  const builds: Record<string, { version: string }[]> = JSON.parse(await read("api/builds"));
  const path = `db2/ItemBonus/csv?build=${builds.wowf![0]!.version}`;
  const csv = await read(path);
  sources.push({ url: `https://wago.tools/${path}`, sha256: createHash("sha256").update(csv).digest("hex") });
  const [header, ...rows] = csv.trim().split(/\r?\n/).map((line) => line.split(","));
  const [value, parent, type] = ["Value_0", "ParentItemBonusListID", "Type"].map((name) => header!.indexOf(name));
  return rows.filter((row) => row[type!] === SUFFIX_BONUS).map((row) => ({ id: row[parent!]!, suffix: row[value!]! }));
}

/** Everything Forever pages need that Blizzard's item service does not answer for every item. */
async function foreverDetails(): Promise<ItemCatalogFile["forever"]> {
  const get = <T>(endpoint: string) => blizzardClient.get<T>(DEFAULT_REGION, `/data/wow/${endpoint}`, "static");
  const upstream = catalogs[0]!;
  const details: NonNullable<ItemCatalogFile["forever"]> = { names: {}, vendorBuy: {}, gear: {}, suffixes: {}, classes: {}, slots: {} };
  const names = await download<string>("names.unbound.enus.json", 10_000);
  for (const [id, item] of Object.entries(upstream)) {
    if (!items[id]) continue;
    if (names[id]) details.names[id] = names[id];
    if (item.vendorBuy) details.vendorBuy[id] = item.vendorBuy;
    if (item.itemLevel && item.inventoryType) details.gear[id] = [item.itemLevel, item.inventoryType];
  }
  const suffixes = await download<{ name: string }>("name-suffixes.enus.json", 40);
  for (const bonus of await bonusSuffixes()) if (suffixes[bonus.suffix]) details.suffixes[bonus.id] = suffixes[bonus.suffix]!.name;
  if (Object.keys(details.suffixes).length < 40) throw new Error("Incomplete suffixes");
  const index = await get<{ item_classes: { id: number; name: string }[] }>("item-class/index");
  for (const { id, name } of index.item_classes) {
    const { item_subclasses } = await get<{ item_subclasses?: { id: number; name: string }[] }>(`item-class/${id}`);
    details.classes[id] = { name, subclasses: Object.fromEntries((item_subclasses ?? []).map((subclass) => [subclass.id, subclass.name])) };
  }
  // Slot names are only on items, so ask for one item of every slot. Newer items are the ones Blizzard answers for.
  for (const slot of new Set(Object.values(details.gear).map(([, type]) => type))) {
    for (const [id] of Object.entries(details.gear).filter(([, [, type]]) => type === slot).reverse().slice(0, 100)) {
      const item = await get<{ inventory_type: { name: string } }>(`item/${id}`).catch(() => null);
      if (item) { details.slots[slot] = item.inventory_type.name; break; }
    }
    if (!details.slots[slot]) throw new Error(`No name for inventory type ${slot}`);
  }
  return details;
}

const data: ItemCatalogFile = {
  metadata: {
    schemaVersion: 1, retrievedAt: new Date().toISOString(), sources,
    attribution: `Derived from Undermine Exchange's public ${forever ? "Forever" : "mainline"} item catalogs. See item-expansions.NOTICE.md.`,
  },
  icons: [...icons.keys()], items, pets, ...(forever && { forever: await foreverDetails() }),
};
const file = forever ? "forever-item-catalog.json.gz" : "item-catalog.json.gz";
const target = new URL(`../data/${file}`, import.meta.url);
const temporary = new URL(`../data/${file}.tmp`, import.meta.url);
await writeFile(temporary, gzipSync(JSON.stringify(data), { level: 9 }));
await rename(temporary, target);
console.log(`Bundled ${Object.keys(items).length} items and ${Object.keys(pets).length} pets with ${icons.size} icons`);
