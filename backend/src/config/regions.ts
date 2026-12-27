import { game } from "./game";

/** A Forever auction house. Every house has its own commodities, so each is a region of its own. */
export interface AuctionHouse {
  id: number;
  rulesetId: number;
}

export interface RegionConfig {
  id: string;
  name: string;
  apiHost: string;
  staticNamespace: string;
  dynamicNamespace: string;
  locale: string;
  auctionHouse?: AuctionHouse;
}

function foreverHouse(id: number, rulesetId: number, name: string): RegionConfig {
  return {
    id: `eu-${id}`,
    name,
    apiHost: "eu.api.blizzard.com",
    staticNamespace: "static-forever-eu",
    dynamicNamespace: "dynamic-forever-eu",
    locale: "en_GB",
    auctionHouse: { id, rulesetId },
  };
}

export const REGIONS: Record<string, RegionConfig> = {
  eu: {
    id: "eu",
    name: "Europe",
    apiHost: "eu.api.blizzard.com",
    staticNamespace: "static-eu",
    dynamicNamespace: "dynamic-eu",
    locale: "en_GB",
  },
  us: {
    id: "us",
    name: "US",
    apiHost: "us.api.blizzard.com",
    staticNamespace: "static-us",
    dynamicNamespace: "dynamic-us",
    locale: "en_US",
  },
  kr: {
    id: "kr",
    name: "Korea",
    apiHost: "kr.api.blizzard.com",
    staticNamespace: "static-kr",
    dynamicNamespace: "dynamic-kr",
    locale: "ko_KR",
  },
  tw: {
    id: "tw",
    name: "Taiwan",
    apiHost: "tw.api.blizzard.com",
    staticNamespace: "static-tw",
    dynamicNamespace: "dynamic-tw",
    locale: "zh_TW",
  },
  // Blizzard names houses only by faction. The rulesets are from its developer
  // forum: https://us.forums.blizzard.com/en/blizzard/t/60822
  "eu-111": foreverHouse(111, 2, "Alliance, Normal"),
  "eu-114": foreverHouse(114, 2, "Horde, Normal"),
  "eu-110": foreverHouse(110, 1, "Alliance, PvP"),
  "eu-113": foreverHouse(113, 1, "Horde, PvP"),
};

export const ACTIVE_REGIONS: readonly string[] = game.id === "forever" ? ["eu-111", "eu-114", "eu-110", "eu-113"] : ["eu"];
export const DEFAULT_REGION = ACTIVE_REGIONS[0]!;

export function getRegion(id: string): RegionConfig {
  const region = REGIONS[id];
  if (!region) {
    throw new Error(`Unknown region: ${id}`);
  }
  return region;
}
