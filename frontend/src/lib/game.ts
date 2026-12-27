/** Which World of Warcraft this build of the site is for. Each game has its own build and its own backend. */
export const FOREVER = process.env.NEXT_PUBLIC_GAME === "forever";
/** Where this build lives on the site. */
export const BASE_PATH = FOREVER ? "/forever" : "";
/** Both games share one browser storage, and their item IDs mean different things. */
export const storageKey = (name: string) => `copper-${FOREVER ? "forever-" : ""}${name}`;

/** Forever has no realms: each faction has one auction house per ruleset. */
export const HOUSES = [
  { id: 111, name: "Alliance, Normal" },
  { id: 110, name: "Alliance, PvP" },
  { id: 114, name: "Horde, Normal" },
  { id: 113, name: "Horde, PvP" },
] as const;
const HOUSE_KEY = storageKey("house-v1");
let house: number | null = null;

export function readHouse(): number {
  if (typeof window === "undefined") return HOUSES[0].id;
  if (house === null) {
    let stored: string | null = null;
    try { stored = localStorage.getItem(HOUSE_KEY); } catch { /* Storage is optional. */ }
    house = HOUSES.find(({ id }) => String(id) === stored)?.id ?? HOUSES[0].id;
  }
  return house;
}

export function writeHouse(id: number): void {
  house = id;
  localStorage.setItem(HOUSE_KEY, String(id));
}

/** The market every price request is about. Each Forever auction house is one of its own. */
export const marketRegion = () => FOREVER ? `eu-${readHouse()}` : "eu";

export type WowheadType = "item" | "spell";
export const wowheadUrl = (type: WowheadType, id: number) => `https://www.wowhead.com/${FOREVER ? "forever/" : ""}${type}=${id}`;
export const wowheadTooltip = (type: WowheadType, id: number) => `${type}=${id}${FOREVER ? "&domain=forever" : ""}`;
