import { createHash } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import type { ItemCatalogFile } from "../services/item-catalog";

interface UpstreamItem { icon?: string; quality?: number; class: number; subclass: number; vendorSell?: number }

const sources: ItemCatalogFile["metadata"]["sources"] = [];
const icons = new Map<string, number>();
const items: ItemCatalogFile["items"] = {};
const pets: ItemCatalogFile["pets"] = {};
async function download<T>(file: string, minimum: number): Promise<Record<string, T>> {
  const url = `https://undermine.exchange/json/mainline/${file}`;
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

for (const catalog of [await download<UpstreamItem>("items.bound.json", 300), await download<UpstreamItem>("items.unbound.json", 30_000)]) {
  for (const [id, item] of Object.entries(catalog)) {
    const icon = iconIndex(item.icon);
    if (icon !== null && /^[1-9]\d*$/.test(id)) items[id] = [icon, item.quality ?? 1, item.class, item.subclass, item.vendorSell ?? 0];
  }
}
const petNames = await download<string>("battlepets.enus.json", 1_000);
for (const [id, pet] of Object.entries(await download<{ icon?: string }>("battlepets.json", 1_000))) {
  const icon = iconIndex(pet.icon);
  if (icon !== null && petNames[id]) pets[id] = [icon, petNames[id]];
}
const data: ItemCatalogFile = {
  metadata: {
    schemaVersion: 1, retrievedAt: new Date().toISOString(), sources,
    attribution: "Derived from Undermine Exchange's public mainline item catalogs. See item-expansions.NOTICE.md.",
  },
  icons: [...icons.keys()], items, pets,
};
const target = new URL("../data/item-catalog.json.gz", import.meta.url);
const temporary = new URL("../data/item-catalog.json.gz.tmp", import.meta.url);
await writeFile(temporary, gzipSync(JSON.stringify(data), { level: 9 }));
await rename(temporary, target);
console.log(`Bundled ${Object.keys(items).length} items and ${Object.keys(pets).length} pets with ${icons.size} icons`);
