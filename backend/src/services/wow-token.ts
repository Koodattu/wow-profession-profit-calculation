import { game } from "../config/game";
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
