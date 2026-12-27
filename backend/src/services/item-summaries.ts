import { inArray } from "drizzle-orm";
import { db } from "../db";
import { items } from "../db/schema";
import { catalogItem } from "./item-catalog";

/** What every list needs to draw an item: icon, name, quality colour and crafting rank. */
export interface ItemSummary {
  id: number;
  name: string;
  itemQuality: number | null;
  qualityRank: number | null;
  icon: string | null;
}

export async function getItemSummaries(ids: Iterable<number>): Promise<Map<number, ItemSummary>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.select({ id: items.id, name: items.name, itemQuality: items.itemQuality, qualityRank: items.qualityRank })
    .from(items).where(inArray(items.id, unique));
  return new Map(rows.map((row) => [row.id, withIcon(row)]));
}

export function withIcon<T extends { id: number; itemQuality: number | null }>(row: T): T & { icon: string | null } {
  const catalog = catalogItem(row.id);
  return { ...row, itemQuality: row.itemQuality ?? catalog?.quality ?? null, icon: catalog?.icon ?? null };
}
