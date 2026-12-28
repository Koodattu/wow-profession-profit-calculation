import { eq, sql } from "drizzle-orm";
import { game } from "../config/game";
import { db } from "../db";
import { tokenPrices } from "../db/schema";
import { blizzardClient } from "./blizzard";

const MAX_AGE_MS = 20 * 60_000;
let cache: { price: number | null; checkedAt: number } | null = null;
let pending: Promise<number | null> | null = null;

/** Current WoW Token price in copper, or null while Blizzard does not answer. */
export async function getTokenPrice(regionId: string): Promise<number | null> {
  // Forever sells no token.
  if (game.id === "forever") return null;
  if (cache && Date.now() - cache.checkedAt < MAX_AGE_MS) return cache.price;
  pending ??= blizzardClient.get<{ price?: number }>(regionId, "/data/wow/token/index", "dynamic")
    .then((token) => token.price ?? null)
    .catch((error) => {
      console.warn("[Token] Could not load the token price:", error instanceof Error ? error.message : error);
      return cache?.price ?? null;
    })
    .then((price) => {
      cache = { price, checkedAt: Date.now() };
      return price;
    })
    .finally(() => { pending = null; });
  // Never hold a page back for the token.
  return cache?.price ?? Promise.race([pending, new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_500))]);
}

/** Keeps the token price of this market refresh. */
export async function recordTokenPrice(regionId: string): Promise<void> {
  const price = await getTokenPrice(regionId);
  if (price === null) return;
  const observedAt = new Date();
  observedAt.setUTCMinutes(0, 0, 0);
  await db.insert(tokenPrices).values({ regionId, observedAt, price }).onConflictDoNothing();
}

/** Hourly prices of the last two weeks and daily averages before them, oldest first. */
export async function getTokenHistory(regionId: string): Promise<{ time: string; price: number }[]> {
  const time = sql<string>`date_trunc(CASE WHEN ${tokenPrices.observedAt} > now() - interval '14 days' THEN 'hour' ELSE 'day' END, ${tokenPrices.observedAt}, 'UTC')`;
  const rows = await db.select({ time, price: sql<number>`round(avg(${tokenPrices.price}))::float8` })
    .from(tokenPrices).where(eq(tokenPrices.regionId, regionId)).groupBy(sql`1`).orderBy(sql`1`);
  return rows.map((row) => ({ time: new Date(row.time).toISOString(), price: row.price }));
}
