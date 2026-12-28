import { BASE_PATH, FOREVER, marketRegion } from "@/lib/game";
import type { HistoryRange } from "@/lib/time-ranges";

const API_BASE =
  typeof window === "undefined"
    ? process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4111"
    : FOREVER ? BASE_PATH : process.env.NEXT_PUBLIC_API_URL || "http://localhost:4111";

// --- Types ---

export interface Profession {
  id: number;
  name: string;
  expansion: string;
}

export interface RecipeCategory {
  id: number;
  name: string;
  professionId: number;
  topCategoryId: number | null;
  topCategoryName: string | null;
}

export interface ProfessionDetail extends Profession {
  categories: RecipeCategory[];
}

/** Statistics from recorded history. Changes are fractions: 0.12 is +12%. */
export interface ItemStats {
  itemId: number;
  market: "commodity" | "realm";
  price: number;
  quantity: number;
  numAuctions: number;
  typical: number | null;
  typical30: number | null;
  change1d: number | null;
  change7d: number | null;
  change30d: number | null;
  change90d: number | null;
  deviation: number | null;
  low30: number | null;
  high30: number | null;
  supplyChange: number | null;
  movedPerDay: number | null;
  turnover: number | null;
  steady: boolean;
  spark: (number | null)[];
}

/** What became of the listings that ended in the last two weeks. */
export interface Sales {
  sold: number;
  ended: number;
  sellRate: number | null;
  soldPerDay: number;
  price: number | null;
  hours: number | null;
}

export interface ItemSummary {
  id: number;
  name: string;
  itemQuality: number | null;
  qualityRank: number | null;
  icon: string | null;
}

export interface MarketRow { item: ItemSummary; stats: ItemStats }
export type MoverPeriod = "day" | "week" | "month" | "quarter";

export interface DipRow extends MarketRow {
  buyPrice: number;
  sellPrice: number;
  units: number;
  profitPerUnit: number;
  roi: number;
  profit: number;
  rate: number | null;
}

export interface SpikeRow extends MarketRow { deviation: number; rate: number | null }

export interface Sector {
  id: string;
  name: string;
  items: number;
  turnover: number;
  change1d: number | null;
  change7d: number | null;
  change30d: number | null;
  spark: (number | null)[];
}

export interface MarketOverview {
  observedAt: string | null;
  /** Days of prices collected so far. */
  days: number;
  sectors: Sector[];
  movers: Record<MoverPeriod, { up: MarketRow[]; down: MarketRow[] }> | null;
  dips: DipRow[];
  spikes: SpikeRow[];
  shortages: MarketRow[];
}

export interface WeekdayEffect { value: number; consistent: boolean }
export interface MarketTiming {
  days: number;
  /** 168 hours from Monday 00:00 server time. */
  hours: (number | null)[] | null;
  weekdays: Array<{ id: string; name: string; traded: (WeekdayEffect | null)[]; price: (WeekdayEffect | null)[] }>;
}

export interface TrackRecord { from: number; to: number; cases: number; rate: number; normalRate: number }
export interface CommodityFlips { days: number; dips: { rows: DipRow[]; choices: FlipChoices | null }; spikes: { rows: SpikeRow[]; choices: FlipChoices | null }; record: { dips: TrackRecord[]; spikes: TrackRecord[] } | null }

export interface TimeFlipRow extends MarketRow {
  /** Server hours. */
  buyHour: number;
  sellHour: number;
  buyPrice: number;
  sellPrice: number;
  profitPerUnit: number;
  units: number;
  profit: number;
  roi: number;
  /** Share of days that should make a profit. */
  chance: number;
  /** 24 server hours against the day's average price. */
  profile: number[];
}

/** Buy now and sell when the price should be highest. */
export interface PriceMove extends MarketRow {
  buyPrice: number;
  sellPrice: number;
  sellAt: string;
  profitPerUnit: number;
  units: number;
  profit: number;
  roi: number;
  /** Share of similar forecasts that ended in a profit. */
  chance: number | null;
  /** Expected change every six hours from now until a week from now, as fractions. */
  path: number[];
}
export type SellWindow = "any" | "weekend" | "reset";
export interface PriceMoves {
  days: number;
  moves: PriceMove[];
  choices: FlipChoices | null;
  /** Price against an average week for 56 slots of three hours, from Monday 00:00 server time. */
  week: (number | null)[] | null;
}

export interface GearFlip {
  item: ItemSummary;
  suffix: string | null;
  buyPrice: number;
  sellPrice: number;
  /** What it should sell for, going by past sales. */
  worth: number;
  /** How many times the price of the same item with an average ending. */
  factor: number | null;
  competing: number;
  profit: number;
  roi: number;
  sellRate: number;
  /** Sales of this exact item, and of its ending on similar gear in every auction house. */
  own: number;
  similar: number;
}

export interface EndingLevel { factor: number; sellRate: number; sold: number; price: number }
/** One entry for every range of item levels, null without sales. */
export interface Ending { suffix: string; levels: (EndingLevel | null)[] }
export interface GearFlips { days: number; flips: GearFlip[]; choices: FlipChoices | null; endings: Ending[]; levels: [from: number, to: number][] }

export type FlipDirection = "to" | "from" | "between";
export interface RealmFlip {
  item: ItemSummary;
  variantId: number;
  realms: number;
  buyRealmId: number;
  buyPrice: number;
  sellRealmId: number | null;
  sellPrice: number;
  competing: number | null;
  profit: number;
  roi: number;
  itemLevel: number | null;
  pet: PetVersion | null;
  sales?: Sales | null;
}

export interface CraftOpportunity {
  item: ItemSummary;
  recipeId: number;
  recipeName: string;
  professionId: number;
  professionName: string;
  outputQuantity: number;
  reagentRank: number;
  outputRank: number;
  hasRanks: boolean;
  cost: number;
  revenue: number;
  netProfit: number;
  margin: number;
  usualProfit: number | null;
  dependable: number;
  soldPerDay: number | null;
  listed?: number | null;
  potential: number | null;
}

/** Listings by price, cheapest first. */
export interface Depth { levels: [price: number, units: number][]; listed: number }

/** Skill at which a recipe reaches rank 2 by itself, and what concentration costs below it by share of that skill. */
export interface Concentration { difficulty: number; costs: { skill: number; points: number }[] }

export interface ConcentrationCraft {
  item: ItemSummary;
  recipeId: number;
  recipeName: string;
  professionId: number;
  professionName: string;
  outputQuantity: number;
  cost: number;
  revenue: number;
  netProfit: number;
  /** What concentration adds over the best the same materials earn without it. */
  gain: number;
  soldPerDay: number | null;
  concentration: Concentration;
}

/** Skill points, wait and source of a WoW Forever recipe. */
export interface RecipeTraining {
  yellowAt: number;
  greyAt: number;
  cooldownHours: number;
  taughtBy: { item: ItemSummary; skill: number; price: number | null } | null;
}

export interface MaterialUse {
  item: ItemSummary;
  recipeId: number;
  recipeName: string;
  professionName: string;
  quantity: number;
  /** Copper one unit brings in this recipe. */
  worth: number;
  soldPerDay: number | null;
}

/** The cheapest way to craft an item. */
export interface CraftCost { recipeId: number; recipeName: string; professionName: string; scenarioKey: string; outputQuantity: number; unitCost: number }

export interface HousePrice { id: string; name: string; price: number | null; typical: number | null; quantity: number; soldPerDay: number | null }

/** Times at which prices were low and high week after week. */
export interface Habit { low: number; high: number; gap: number }

export interface DisenchantFlip {
  item: ItemSummary;
  buyPrice: number;
  value: number;
  profit: number;
  roi: number;
  units: number;
  total: number;
}

export interface RecipeLink {
  recipeId: number;
  recipeName: string;
  professionName: string;
  outputItemId: number | null;
  itemQuality: number | null;
  icon: string | null;
}

export interface ItemInsights {
  stats: ItemStats | null;
  sales?: Sales | null;
  reversion: TrackRecord | null;
  /** Server hour and weekday, Monday first. */
  habits?: { hour: Habit | null; weekday: Habit | null } | null;
  /** Value after the auction cut, on average. */
  disenchant?: { value: number | null; results: { item: ItemSummary; chance: number; quantity: number; price: number | null }[] } | null;
  vendorSell: number | null;
  vendorBuy: number | null;
  ranks: Array<ItemSummary & { price: number | null }>;
  craftedBy: RecipeLink[];
  usedIn: RecipeLink[];
}

export interface ReagentCost {
  icon?: string | null;
  slotIndex: number;
  itemId: number;
  itemName: string;
  itemQuality: number | null;
  qualityRank?: number | null;
  quantity: number;
  unitPrice: number | null;
  totalPrice: number | null;
  /** Bought from a vendor, not the auction house. */
  fromVendor?: boolean;
  /** What a vendor asks for one, also when it is listed for less. */
  vendorPrice?: number;
}

export interface RecipeCostResult {
  reagents: ReagentCost[];
  totalCost: number | null;
  reagentsComplete?: boolean;
}

export interface RankScenario {
  scenarioKey: string;
  reagentRank: 1 | 2;
  outputRank: 1 | 2;
  cost: RecipeCostResult;
  outputItemId: number | null;
  outputItemName: string | null;
  outputItemQuality: number | null;
  outputQuantity: number;
  outputUnitPrice: number | null;
  outputVariantCount?: number;
  outputTotalPrice: number | null;
  profit: number | null;
  outputIcon?: string | null;
  outputMarket?: Pick<ItemStats, "typical" | "change7d" | "movedPerDay" | "spark"> & Partial<Pick<ItemStats, "market">> | null;
  isSalvage?: boolean;
  inputItemId?: number;
}

export interface ProfessionRecipeCost {
  recipeId: number;
  recipeName: string;
  categoryId: number | null;
  qualityTierType: string;
  affectedByMulticraft: boolean;
  affectedByResourcefulness: boolean;
  training?: RecipeTraining | null;
  scenarios: RankScenario[];
}

export interface RecipeProfitResult {
  recipeId: number;
  recipeName: string;
  qualityTierType: string;
  affectedByMulticraft: boolean;
  affectedByResourcefulness: boolean;
  professionId: number;
  professionName: string;
  concentration?: Concentration | null;
  training?: RecipeTraining | null;
  scenarios: RankScenario[];
}

export interface RecipeHistoryPoint {
  [key: string]: string | number | null;
  time: string;
  cost: number | null;
  output: number | null;
  outputQuantity: number | null;
}

export interface RecipeHistoryResponse {
  recipeId: number;
  range: HistoryRange;
  scenarios: Array<{ scenarioKey: string; points: RecipeHistoryPoint[] }>;
}

export interface Item {
  id: number;
  name: string;
  icon?: string | null;
  itemQuality: number | null;
  qualityRank: number | null;
  isReagent: boolean;
  isCraftedOutput: boolean;
  marketType: "commodity" | "realm" | null;
  itemClass: string | null;
  itemSubclass: string | null;
  inventoryType: string | null;
}

export interface PricePoint {
  time: string;
  resolution?: "hourly" | "daily" | "current";
  sample_count?: number | null;
  average_is_exact?: boolean | null;
  min_price: number | null;
  avg_price: number | null;
  median_price: number | null;
  max_price: number | null;
  total_quantity: number | null;
}

export interface ItemWithPrice {
  id: number;
  /** Name of the caged pet the row is about. */
  pet?: string;
  name: string;
  icon?: string | null;
  stats?: ItemStats | null;
  sales?: Sales | null;
  itemQuality: number | null;
  qualityRank: number | null;
  isReagent: boolean;
  isCraftedOutput: boolean;
  marketType: "commodity" | "realm" | null;
  priceSource: "commodity" | "realm" | null;
  latestPrice: MarketPrice | null;
  regionLatestPrice: MarketPrice | null;
  realmLatestPrice: MarketPrice | null;
  /** What a vendor pays for one. */
  vendorSell?: number | null;
  itemClass?: string | null;
  itemSubclass?: string | null;
  inventoryType?: string | null;
}

export interface ItemFilters {
  expansion?: string;
  type?: string;
  search?: string;
  searchMode?: string;
  category?: string;
  subcategory?: string;
  slot?: string;
  rarity?: string;
  rank?: string;
  usage?: string;
  profession?: number;
  availability?: string;
  minPrice?: number;
  maxPrice?: number;
  minQuantity?: number;
  maxQuantity?: number;
  sort?: string;
  /** "true" keeps items that trade often enough for their changes to mean something. */
  traded?: string;
}

export interface ItemFilterOptions {
  categories: Array<{ name: string; subcategories: string[] }>;
  slots: string[];
  professions: Array<{ id: number; name: string; expansion: string }>;
}

export interface MarketPrice {
  minPrice: number;
  avgPrice: number;
  medianPrice: number | null;
  totalQuantity?: number;
  numAuctions?: number;
  observedAt?: string;
  variantCount?: number;
}

export interface ItemListResponse {
  items: ItemWithPrice[];
  total: number;
  page: number;
  totalPages: number;
}

export interface SearchResult {
  pets: { itemId: number; name: string; icon: string; quality: number | null; price: number }[];
  items: Array<ItemSummary & { price: number | null }>;
  recipes: {
    id: number;
    name: string;
    icon: string | null;
    professionId: number;
    professionName: string;
  }[];
}

export interface RealmPrice {
  realm_id: number;
  realm_name: string | null;
  min_buyout: number;
  avg_buyout: number;
  total_quantity: number;
  variant_count: number;
  observed_at: string;
}

export interface PetVersion { name: string; icon: string; level: number | null; quality: number | null }

export interface GearVariant {
  key: string;
  context: number | null;
  bonusLists: number[];
  modifiers: { type: number; value: number }[];
  pet: PetVersion | null;
  itemLevel: number | null;
  /** Random suffix of a Forever item, such as "of the Bear". */
  suffix?: string | null;
  sales?: Sales | null;
  upgrade: { group: number; level: number; max: number; name?: string; fullName?: string; seasonId?: number } | null;
  tags: string[];
  stats: { id: number; name: string }[];
  sockets: number;
  craftedStats: number[];
  detailsIncomplete: boolean;
  unknownBonusIds: number[];
  wowhead: { url: string; tooltip: string };
  realms: { connectedRealmId: number; minBuyout: number; totalQuantity: number; numAuctions: number; observedAt: string }[];
}

export interface GearVariantsResponse {
  dataVersion: { wowBuild: string; contentHash: string; generatedAt: string };
  variants: GearVariant[];
}

export interface GearListingsResponse {
  listings: { id: string; buyout: number; quantity: number; bid: number | null; timeLeft: string | null }[];
  total: number;
  page: number;
  totalPages: number;
  observedAt: string | null;
  detailsAvailable: boolean;
}

export function fetchGearVariants(itemId: number, pet?: string): Promise<GearVariantsResponse> {
  return apiFetch(`/api/items/${itemId}/variants${pet === undefined ? "" : `?${new URLSearchParams({ pet })}`}`);
}

export interface ListedPet {
  name: string;
  icon: string;
  quality: number | null;
  /** Lowest price on the chosen realm. */
  price: number | null;
  /** Median over all EU realms. */
  usual: number;
  listed: number;
  realms: number;
}

export function fetchListedPets(connectedRealmId?: number): Promise<{ pets: ListedPet[] }> {
  return apiFetch(`/api/items/pets${qs({ connectedRealmId: connectedRealmId?.toString() })}`);
}

export function fetchGearListings(itemId: number, realmId: number, variant: string, page: number): Promise<GearListingsResponse> {
  return apiFetch(`/api/items/${itemId}/listings?${new URLSearchParams({ connectedRealmId: String(realmId), variant, page: String(page) })}`);
}

export interface Realm {
  id: number;
  connectedRealmId: number;
  name: string;
  slug: string;
}

export interface ConnectedRealmGroup {
  connected_realm_id: number;
  realms: Realm[];
}

export interface MarketSummary {
  region: string;
  itemCount: number;
  commodityCount: number;
  realmItemCount: number;
  pendingMetadataCount: number;
  commodityObservedAt: string | null;
  realmOldestObservedAt: string | null;
  realmNewestObservedAt: string | null;
  connectedRealmCount: number;
  tokenPrice: number | null;
  selectedRealm: { id: number; name: string } | null;
}

// --- Fetch helpers ---

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

async function apiFetch<T>(requested: string): Promise<T> {
  // Retail has one region, which is the backend's default. Forever has one per auction house.
  const path = FOREVER ? `${requested}${requested.includes("?") ? "&" : "?"}region=${marketRegion()}` : requested;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("Request timed out")), 15_000);
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: controller.signal });
    if (!res.ok) {
      throw new ApiError(res.status, `API ${res.status}: ${res.statusText} — ${path}`);
    }
    // Keep the deadline active while reading the body, not just the headers.
    return await res.json() as T;
  } finally {
    clearTimeout(timeout);
  }
}

function qs(params: Record<string, string | undefined>): string {
  const entries = Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined && !(FOREVER && entry[0] === "region"));
  if (entries.length === 0) return "";
  return "?" + new URLSearchParams(entries).toString();
}

// --- API functions ---

export function fetchProfessions(): Promise<Profession[]> {
  return apiFetch("/api/professions");
}

export function fetchProfession(id: number): Promise<ProfessionDetail> {
  return apiFetch(`/api/professions/${id}`);
}

export function fetchProfessionCosts(id: number, region = "eu"): Promise<ProfessionRecipeCost[]> {
  return apiFetch(`/api/crafting/professions/${id}${qs({ region })}`);
}

export function fetchProfessionCostsForRealm(id: number, region = "eu", connectedRealmId?: number): Promise<ProfessionRecipeCost[]> {
  return apiFetch(`/api/crafting/professions/${id}${qs({ region, connectedRealmId: connectedRealmId?.toString() })}`);
}

export function fetchRecipeCost(id: number, region = "eu", connectedRealmId?: number): Promise<RecipeProfitResult> {
  return apiFetch(`/api/crafting/recipes/${id}${qs({ region, connectedRealmId: connectedRealmId?.toString() })}`);
}

export function fetchRecipeCosts(ids: number[], connectedRealmId: number): Promise<RecipeProfitResult[]> {
  return apiFetch(`/api/crafting/recipes${qs({ ids: ids.join(","), region: "eu", connectedRealmId: String(connectedRealmId) })}`);
}

export function fetchRecipeHistory(
  id: number,
  range: HistoryRange,
  connectedRealmId: number,
  region = "eu",
): Promise<RecipeHistoryResponse> {
  return apiFetch(
    `/api/crafting/recipes/${id}/history${qs({
      region,
      range,
      connectedRealmId: connectedRealmId.toString(),
    })}`,
  );
}

export function fetchItem(id: number): Promise<Item> {
  return apiFetch(`/api/items/${id}`);
}

export function fetchItemPrices(
  id: number,
  region = "eu",
  range: HistoryRange = "24h",
  options?: { type?: "auto" | "commodity" | "realm"; connectedRealmId?: number },
): Promise<PricePoint[]> {
  return apiFetch(
    `/api/items/${id}/prices${qs({
      region,
      range,
      type: options?.type,
      connectedRealmId: options?.connectedRealmId?.toString(),
    })}`,
  );
}

export function fetchItems(params: ItemFilters & { region?: string; page?: number; limit?: number; connectedRealmId?: number } = {}): Promise<ItemListResponse> {
  return apiFetch(`/api/items${qs(Object.fromEntries(Object.entries(params)
    .filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)])))}`);
}

export function fetchItemFilterOptions(): Promise<ItemFilterOptions> {
  return apiFetch("/api/items/filters");
}

export function fetchSearch(q: string, region = "eu"): Promise<SearchResult> {
  return apiFetch(`/api/search${qs({ q, region })}`);
}

export function fetchItemRealmPrices(itemId: number, region = "eu", range = "24h"): Promise<RealmPrice[]> {
  return apiFetch(`/api/items/${itemId}/realm-prices${qs({ region, range })}`);
}

export function fetchRealms(region = "eu"): Promise<ConnectedRealmGroup[]> {
  return apiFetch(`/api/realms${qs({ region })}`);
}

export function fetchMarketSummary(): Promise<MarketSummary> {
  return apiFetch("/api/market/summary");
}

export function fetchMarketOverview(): Promise<MarketOverview> {
  return apiFetch("/api/market/overview");
}

export function fetchMarketTiming(sector: string): Promise<MarketTiming> {
  return apiFetch(`/api/market/timing${qs({ sector })}`);
}

export interface FilterChoice { value: string; count: number }

/** Kinds of item a list of flips can be narrowed down to. */
export interface FlipChoices {
  categories: FilterChoice[];
  subcategories: FilterChoice[];
  slots: FilterChoice[];
  rarities: FilterChoice[];
}

/** The budget is in copper. */
export type FlipFilterQuery = Partial<Record<"category" | "subcategory" | "slot" | "rarity" | "budget", string>>;

export function fetchCommodityFlips(filters: FlipFilterQuery): Promise<CommodityFlips> {
  return apiFetch(`/api/market/dips${qs(filters)}`);
}

export function fetchTimeFlips(filters: FlipFilterQuery): Promise<{ days: number; flips: TimeFlipRow[]; choices: FlipChoices | null }> {
  return apiFetch(`/api/market/time-flips${qs(filters)}`);
}

export function fetchPriceMoves(sell: SellWindow, filters: FlipFilterQuery): Promise<PriceMoves> {
  return apiFetch(`/api/market/price-moves${qs({ sell, ...filters })}`);
}

export function fetchGearFlips(filters: FlipFilterQuery): Promise<GearFlips> {
  return apiFetch(`/api/market/gear-flips${qs(filters)}`);
}

export function fetchDisenchantFlips(filters: FlipFilterQuery): Promise<{ rows: DisenchantFlip[]; choices: FlipChoices | null }> {
  return apiFetch(`/api/market/disenchant${qs(filters)}`);
}

/** `realms` are the ones to trade between. */
export function fetchRealmFlips(connectedRealmId: number, direction: FlipDirection, kind: string | undefined, filters: FlipFilterQuery, realms?: readonly number[]): Promise<{ rows: RealmFlip[]; choices: FlipChoices | null }> {
  return apiFetch(`/api/market/realm-flips${qs({ connectedRealmId: String(connectedRealmId), direction, kind, realms: realms?.join(","), ...filters })}`);
}

export interface MarketPoint { day: string; value: number; units: number; items: number; traded: number | null }

/** One kind of item: a category, or a subcategory of the chosen one. */
export interface MarketType extends Omit<MarketPoint, "day"> {
  category: string | null;
  subcategory?: string | null;
  change7d: number | null;
  change30d: number | null;
  spark: (number | null)[];
}

export function fetchMarketTotals(query: Partial<Record<"type" | "category" | "subcategory" | "rarity", string>>): Promise<{ points: MarketPoint[]; types: MarketType[] }> {
  return apiFetch(`/api/market/totals${qs(query)}`);
}

export function fetchBestCrafts(connectedRealmId: number): Promise<CraftOpportunity[]> {
  return apiFetch(`/api/crafting/best${qs({ connectedRealmId: String(connectedRealmId) })}`);
}

export function fetchConcentrationCrafts(connectedRealmId: number): Promise<ConcentrationCraft[]> {
  return apiFetch(`/api/crafting/concentration${qs({ connectedRealmId: String(connectedRealmId) })}`);
}

export function fetchCraftCosts(ids: readonly number[], connectedRealmId: number): Promise<Record<string, CraftCost>> {
  return apiFetch(`/api/crafting/costs${qs({ ids: ids.join(","), connectedRealmId: String(connectedRealmId) })}`);
}

export function fetchMaterialUses(itemId: number, connectedRealmId: number): Promise<MaterialUse[]> {
  return apiFetch(`/api/crafting/uses/${itemId}${qs({ connectedRealmId: String(connectedRealmId) })}`);
}

export function fetchDepths(ids: readonly number[]): Promise<{ observedAt: string | null; items: Record<string, Depth> }> {
  return apiFetch(`/api/items/depth${qs({ ids: ids.join(",") })}`);
}

export function fetchHousePrices(itemId: number): Promise<HousePrice[]> {
  return apiFetch(`/api/items/${itemId}/houses`);
}

export function fetchTokenHistory(): Promise<{ time: string; price: number }[]> {
  return apiFetch("/api/market/token");
}

export function fetchItemInsights(id: number): Promise<ItemInsights> {
  return apiFetch(`/api/items/${id}/insights`);
}

/** Watched items with their current prices. */
export function fetchItemsById(ids: number[], connectedRealmId?: number): Promise<ItemListResponse> {
  return apiFetch(`/api/items${qs({ ids: ids.join(","), limit: "200", connectedRealmId: connectedRealmId?.toString() })}`);
}

// --- Utilities ---

const AUCTION_CUT = 0.05;
/** What a sale leaves after materials and the auction house cut. */
export function netProfit(revenue: number | null | undefined, cost: number | null | undefined): number | null {
  return revenue == null || cost == null ? null : Math.floor(revenue * (1 - AUCTION_CUT)) - cost;
}
