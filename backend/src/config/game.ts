/**
 * One process serves one game. Retail and WoW Forever reuse the same item and
 * recipe IDs for different things, so each runs with its own database.
 */
export type GameId = "retail" | "forever";

interface GameConfig {
  id: GameId;
  /** Copper that must change hands per day before an item's price changes mean something. */
  minTurnover: number;
  /** Copper below which a craft is not worth listing. */
  minCraftProfit: number;
  /** Market analysis follows the newest expansion only, instead of every commodity. */
  newestExpansionOnly: boolean;
  /** Minute of the hour for reading prices. The games take turns, because they share a server. */
  refreshMinute: number;
  /** Hours a listing can be posted for. */
  listingHours: readonly number[];
  /**
   * Whether a realm item listed again at the same price or less was cancelled, not sold.
   * Such pairs are far above chance in retail, and no more than chance in Forever.
   */
  sellersRepost: boolean;
}

const GAMES: Record<GameId, GameConfig> = {
  retail: { id: "retail", minTurnover: 50_000 * 10_000, minCraftProfit: 10_000, newestExpansionOnly: true, refreshMinute: 5, listingHours: [12, 24, 48], sellersRepost: true },
  // Gold is worth far more in Forever: a stack of common herbs costs silver.
  forever: { id: "forever", minTurnover: 50 * 10_000, minCraftProfit: 1_000, newestExpansionOnly: false, refreshMinute: 25, listingHours: [2, 8, 24], sellersRepost: false },
};

// Read directly, because the Blizzard client and its tests need no other settings.
const id = process.env.GAME || "retail";
if (!Object.hasOwn(GAMES, id)) throw new Error("GAME must be retail or forever");

export const game = GAMES[id as GameId];
