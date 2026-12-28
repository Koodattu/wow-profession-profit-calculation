import { game } from "../config/game";
import { getCommodityDepths } from "./commodity-depth";
import { getMarketAnalytics, getObservation } from "./market-analytics";
import { getListedPets } from "./pet-market";
import { getVariantMarkets } from "./realm-flips";

/** Works out what every visitor shares, so the first one after new prices does not wait for it. */
export async function warmMarket(regionId: string): Promise<void> {
  try {
    await getMarketAnalytics(regionId);
    await getCommodityDepths(regionId);
    const observation = await getObservation(regionId);
    if (game.id === "forever" || !observation) return;
    await getVariantMarkets(regionId, observation.key);
    await getListedPets(regionId, observation.key);
  } catch (error) {
    console.error(`[Market] Could not prepare ${regionId}:`, error);
  }
}
