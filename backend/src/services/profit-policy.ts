/** Share of every sale kept by the auction house. */
export const AUCTION_CUT = 0.05;

/** Above this, listings are mostly placeholders nobody expects to sell. */
export const MAX_PRICE = 2_000_000 * 10_000;

export function calculateGrossProfit(outputTotalPrice: number | null, totalCost: number | null): number | null {
  if (outputTotalPrice === null || totalCost === null) return null;
  return outputTotalPrice - totalCost;
}

/** What is left after materials and the auction house cut. */
export function calculateNetProfit(outputTotalPrice: number | null, totalCost: number | null): number | null {
  if (outputTotalPrice === null || totalCost === null) return null;
  return Math.floor(outputTotalPrice * (1 - AUCTION_CUT)) - totalCost;
}
