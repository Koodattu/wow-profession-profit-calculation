import { getRegion, type AuctionHouse } from "../config/regions";
import type { AuctionSource, CommodityAuctionInput, RealmAuctionInput } from "./auction-refresh";
import { blizzardClient } from "./blizzard";

interface CommodityResponse {
  auctions: CommodityAuctionInput[];
}

interface RealmAuctionResponse {
  auctions: RealmAuctionInput[];
}

const houseEndpoint = (house: AuctionHouse) => `/data/wow/ruleset/${house.rulesetId}/auctions/${house.id}`;

export const blizzardAuctionSource: AuctionSource = {
  async fetchCommodityAuctions(regionId) {
    const { auctionHouse } = getRegion(regionId);
    const { data, changedAt } = await blizzardClient.getDated<CommodityResponse>(
      regionId,
      auctionHouse ? `${houseEndpoint(auctionHouse)}/commodities` : "/data/wow/auctions/commodities",
      "dynamic",
    );
    return { auctions: data.auctions, publishedAt: changedAt };
  },

  async fetchRealmAuctions(regionId, connectedRealmId) {
    const { auctionHouse } = getRegion(regionId);
    const data = await blizzardClient.get<RealmAuctionResponse>(
      regionId,
      auctionHouse ? houseEndpoint(auctionHouse) : `/data/wow/connected-realm/${connectedRealmId}/auctions`,
      "dynamic",
    );
    return data.auctions;
  },
};
