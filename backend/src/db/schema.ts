import { pgTable, pgView, text, integer, serial, bigserial, bigint, numeric, boolean, timestamp, date, jsonb, index, uniqueIndex, primaryKey, customType, doublePrecision, real } from "drizzle-orm/pg-core";
import type { GearData } from "../services/gear-data";

export const gearReference = pgTable("gear_reference", {
  id: text("id").primaryKey(),
  data: jsonb("data").$type<GearData>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export interface RealmListing {
  id: string;
  buyout: number;
  quantity: number;
  bid: number | null;
  timeLeft: string | null;
}

// Version 1: auction ID, total buyout, quantity, bid, time left. API objects remain unchanged.
export type StoredRealmListing = [string, number, number, number | null, string | null];

// ─── Static Data (from game-data-parsed) ─────────────────────────────

export const professions = pgTable("professions", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  expansion: text("expansion").notNull().default("Midnight"),
});

export const recipeCategories = pgTable("recipe_categories", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  professionId: integer("profession_id")
    .notNull()
    .references(() => professions.id),
  topCategoryId: integer("top_category_id"),
  topCategoryName: text("top_category_name"),
});

export const items = pgTable(
  "items",
  {
    id: integer("id").primaryKey(),
    name: text("name").notNull(),
    itemQuality: integer("item_quality"),
    qualityRank: integer("quality_rank"),
    isReagent: boolean("is_reagent").notNull().default(false),
    isCraftedOutput: boolean("is_crafted_output").notNull().default(false),
    marketType: text("market_type"),
    metadataStatus: text("metadata_status").notNull().default("complete"),
    itemClass: text("item_class"),
    itemSubclass: text("item_subclass"),
    inventoryType: text("inventory_type"),
    metadataUpdatedAt: timestamp("metadata_updated_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_items_name").on(t.name),
    index("idx_items_market_type").on(t.marketType),
    index("idx_items_market_name").on(t.marketType, t.name),
    index("idx_items_metadata_queue").on(t.metadataStatus, t.metadataUpdatedAt),
  ],
);

// Independent of discovered items: future auctions use the same reference
// immediately, without changing or backfilling market-owned item metadata.
export const itemExpansions = pgTable("item_expansions", {
  itemId: integer("item_id").primaryKey(),
  expansion: integer("expansion").notNull(),
});

export const itemExpansionReference = pgTable("item_expansion_reference", {
  id: text("id").primaryKey(),
  contentHash: text("content_hash").notNull(),
});

export const itemProfessions = pgTable(
  "item_professions",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    professionId: integer("profession_id")
      .notNull()
      .references(() => professions.id),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.professionId] })],
);

export const recipes = pgTable("recipes", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  professionId: integer("profession_id")
    .notNull()
    .references(() => professions.id),
  categoryId: integer("category_id").references(() => recipeCategories.id),
  outputItemId: integer("output_item_id").references(() => items.id),
  outputQuantityMin: integer("output_quantity_min").notNull().default(1),
  outputQuantityMax: integer("output_quantity_max").notNull().default(1),
  qualityTierType: text("quality_tier_type").notNull().default("none"),
  affectedByMulticraft: boolean("affected_by_multicraft").notNull().default(false),
  affectedByResourcefulness: boolean("affected_by_resourcefulness").notNull().default(false),
  affectedByIngenuity: boolean("affected_by_ingenuity").notNull().default(false),
});

export const recipeOutputQualities = pgTable("recipe_output_qualities", {
  id: serial("id").primaryKey(),
  recipeId: integer("recipe_id")
    .notNull()
    .references(() => recipes.id),
  rank: integer("rank").notNull(),
  qualityId: integer("quality_id").notNull(),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  itemQuality: integer("item_quality"),
});

export const recipeReagentSlots = pgTable("recipe_reagent_slots", {
  id: serial("id").primaryKey(),
  recipeId: integer("recipe_id")
    .notNull()
    .references(() => recipes.id),
  slotIndex: integer("slot_index").notNull(),
  quantity: integer("quantity").notNull(),
  required: boolean("required").notNull().default(true),
  reagentType: integer("reagent_type").notNull(),
  slotText: text("slot_text").notNull().default(""),
});

export const recipeReagentSlotOptions = pgTable("recipe_reagent_slot_options", {
  id: serial("id").primaryKey(),
  slotId: integer("slot_id")
    .notNull()
    .references(() => recipeReagentSlots.id),
  optionIndex: integer("option_index").notNull(),
  itemId: integer("item_id").references(() => items.id),
  reagentName: text("reagent_name").notNull(),
});

export const recipeSalvageTargets = pgTable("recipe_salvage_targets", {
  id: serial("id").primaryKey(),
  recipeId: integer("recipe_id")
    .notNull()
    .references(() => recipes.id),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
});

// ─── Infrastructure (from Blizzard API) ──────────────────────────────

export const regions = pgTable("regions", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  apiHost: text("api_host").notNull(),
  oauthHost: text("oauth_host").notNull().default("oauth.battle.net"),
});

export const connectedRealms = pgTable(
  "connected_realms",
  {
    id: integer("id").notNull(),
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id),
  },
  (t) => [primaryKey({ columns: [t.id, t.regionId] })],
);

export const realms = pgTable(
  "realms",
  {
    id: integer("id").notNull(),
    regionId: text("region_id").notNull(),
    connectedRealmId: integer("connected_realm_id").notNull(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    locale: text("locale"),
    timezone: text("timezone"),
    realmType: text("realm_type"),
    population: text("population"),
  },
  (t) => [primaryKey({ columns: [t.id, t.regionId] })],
);

export const syncJobs = pgTable("sync_jobs", {
  name: text("name").primaryKey(),
  status: text("status").notNull().default("idle"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  lastError: text("last_error"),
});

export const marketRefreshCycles = pgTable(
  "market_refresh_cycles",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id),
    trigger: text("trigger").notNull(),
    status: text("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    totalScopes: integer("total_scopes").notNull().default(0),
    succeededScopes: integer("succeeded_scopes").notNull().default(0),
    failedScopes: integer("failed_scopes").notNull().default(0),
    skippedScopes: integer("skipped_scopes").notNull().default(0),
    statusReason: text("status_reason"),
    lastError: text("last_error"),
  },
  (t) => [index("idx_market_refresh_cycles_region_time").on(t.regionId, t.startedAt)],
);

export const auctionSyncRuns = pgTable(
  "auction_sync_runs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    cycleId: bigint("cycle_id", { mode: "number" }).references(() => marketRefreshCycles.id, { onDelete: "set null" }),
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id),
    scope: text("scope").notNull(),
    connectedRealmId: integer("connected_realm_id"),
    status: text("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    observedAt: timestamp("observed_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    rowCount: integer("row_count"),
    lastError: text("last_error"),
  },
  (t) => [index("idx_auction_sync_runs_scope_time").on(t.regionId, t.scope, t.finishedAt), index("idx_auction_sync_runs_status").on(t.status)],
);

// Current market state is kept separately from history so normal reads remain
// small and an item disappearing from an auction payload is represented exactly.
// Realm 0 denotes the region-wide commodity feed. Row timestamps in the latest
// tables identify the last content change; this table records every observation.
export const marketObservations = pgTable("market_observations", {
  regionId: text("region_id").notNull().references(() => regions.id, { onDelete: "cascade" }),
  connectedRealmId: integer("connected_realm_id").notNull(),
  syncRunId: bigint("sync_run_id", { mode: "number" }).notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.regionId, t.connectedRealmId] })]);

export const commodityLatest = pgTable(
  "commodity_latest",
  {
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    syncRunId: bigint("sync_run_id", { mode: "number" }).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    minPrice: bigint("min_price", { mode: "number" }).notNull(),
    avgPrice: bigint("avg_price", { mode: "number" }).notNull(),
    medianPrice: bigint("median_price", { mode: "number" }).notNull(),
    maxPrice: bigint("max_price", { mode: "number" }).notNull(),
    totalQuantity: bigint("total_quantity", { mode: "number" }).notNull(),
    numAuctions: integer("num_auctions").notNull(),
    priceP10: bigint("price_p10", { mode: "number" }).notNull(),
    priceP25: bigint("price_p25", { mode: "number" }).notNull(),
    totalValue: numeric("total_value", { precision: 40, scale: 0 }),
  },
  (t) => [primaryKey({ columns: [t.regionId, t.itemId] }), index("idx_commodity_latest_observed").on(t.regionId, t.observedAt)],
);

export const realmVariants = pgTable("realm_variants", {
  id: serial("id").primaryKey(),
  unreferencedAt: timestamp("unreferenced_at", { withTimezone: true }),
  variantKey: text("variant_key").notNull().unique(),
  context: integer("context"),
  bonusLists: jsonb("bonus_lists").$type<number[]>().notNull(),
  modifiers: jsonb("modifiers").$type<{ type: number; value: number }[]>().notNull(),
  petBreedId: integer("pet_breed_id"),
  petLevel: integer("pet_level"),
  petQualityId: integer("pet_quality_id"),
  petSpeciesId: integer("pet_species_id"),
});

export const realmLatest = pgTable(
  "realm_latest",
  {
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id),
    connectedRealmId: integer("connected_realm_id").notNull(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    variantId: integer("variant_id").notNull().references(() => realmVariants.id),
    listings: jsonb("listings").$type<StoredRealmListing[]>(),
    syncRunId: bigint("sync_run_id", { mode: "number" }).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    minBuyout: bigint("min_buyout", { mode: "number" }).notNull(),
    avgBuyout: bigint("avg_buyout", { mode: "number" }).notNull(),
    medianBuyout: bigint("median_buyout", { mode: "number" }).notNull(),
    totalValue: numeric("total_value", { precision: 40, scale: 0 }),
    maxBuyout: bigint("max_buyout", { mode: "number" }).notNull(),
    totalQuantity: bigint("total_quantity", { mode: "number" }).notNull(),
    numAuctions: integer("num_auctions").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.regionId, t.connectedRealmId, t.itemId, t.variantId] }),
    index("idx_realm_latest_item").on(t.regionId, t.itemId),
    index("idx_realm_latest_variant").on(t.variantId),
  ],
);

// ─── Sold, Expired And Cancelled Listings ────────────────────────────

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** Newest listing ID at each observation. IDs only grow, so this dates every listing. */
export const auctionClock = pgTable("auction_clock", {
  regionId: text("region_id").notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  newestId: bigint("newest_id", { mode: "number" }).notNull(),
}, (t) => [primaryKey({ columns: [t.regionId, t.observedAt] })]);

/** The latest commodity listings one by one, compressed, to compare the next observation with. */
export const commodityListings = pgTable("commodity_listings", {
  regionId: text("region_id").primaryKey(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  listings: bytea("listings").notNull(),
});

/** WoW Token price at each market refresh. Blizzard only tells the current one. */
export const tokenPrices = pgTable("token_prices", {
  regionId: text("region_id").notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  price: bigint("price", { mode: "number" }).notNull(),
}, (t) => [primaryKey({ columns: [t.regionId, t.observedAt] })]);

/** How the listings that ended on a UTC day ended, over the whole region. Counted in units. */
export const listingOutcomes = pgTable("listing_outcomes", {
  regionId: text("region_id").notNull(),
  day: date("day").notNull(),
  itemId: integer("item_id").notNull(),
  // Forever: item bonus ID of the random suffix. Otherwise 0.
  version: integer("version").notNull(),
  sold: bigint("sold", { mode: "number" }).notNull(),
  expired: bigint("expired", { mode: "number" }).notNull(),
  cancelled: bigint("cancelled", { mode: "number" }).notNull(),
  soldValue: bigint("sold_value", { mode: "number" }).notNull(),
  soldHours: doublePrecision("sold_hours").notNull(),
  soldAged: bigint("sold_aged", { mode: "number" }).notNull(),
}, (t) => [primaryKey({ columns: [t.regionId, t.day, t.itemId, t.version] })]);

/**
 * Every item listed on a UTC day, kept for good. One row per market with arrays
 * aligned by item, because a row per item and day would take many times the space.
 */
export const marketDays = pgTable("market_days", {
  regionId: text("region_id").notNull(),
  day: date("day").notNull(),
  market: text("market").$type<"commodity" | "realm">().notNull(),
  /** Hourly observations averaged so far. */
  samples: integer("samples").notNull(),
  itemIds: integer("item_ids").array().notNull(),
  /** Usual lowest price of the day. Realm items: median of the realms' lowest prices. */
  prices: doublePrecision("prices").array().notNull(),
  quantities: real("quantities").array().notNull(),
  /** Commodities: units that seem to have been bought, judged by shrinking supply. Missing until the day is over, NaN when too few hours were observed. */
  moved: real("moved").array(),
  /** Units counted as sold from listings that ended early. Missing on days before the count began. */
  sold: real("sold").array(),
  /** Units listed in each UTC hour, 24 per item, of the items whose busy hours are shown. Kept while market analysis looks back that far. */
  hourlyIds: integer("hourly_ids").array(),
  hourlyQuantities: real("hourly_quantities").array(),
}, (t) => [primaryKey({ columns: [t.regionId, t.market, t.day] })]);

// ─── Time-Series Price Tables ────────────────────────────────────────

export const commoditySnapshots = pgTable(
  "commodity_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    snapshotTime: timestamp("snapshot_time", { withTimezone: true }).notNull(),
    minPrice: bigint("min_price", { mode: "number" }).notNull(),
    avgPrice: bigint("avg_price", { mode: "number" }),
    medianPrice: bigint("median_price", { mode: "number" }),
    maxPrice: bigint("max_price", { mode: "number" }),
    totalQuantity: bigint("total_quantity", { mode: "number" }).notNull(),
    numAuctions: integer("num_auctions"),
    priceP10: bigint("price_p10", { mode: "number" }),
    priceP25: bigint("price_p25", { mode: "number" }),
    totalValue: numeric("total_value", { precision: 40, scale: 0 }),
  },
  (t) => [index("idx_commodity_item_time").on(t.itemId, t.snapshotTime), index("idx_commodity_snapshot_time").on(t.snapshotTime)],
);

export const realmSnapshots = pgTable(
  "realm_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    connectedRealmId: integer("connected_realm_id").notNull(),
    regionId: text("region_id").notNull(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    snapshotTime: timestamp("snapshot_time", { withTimezone: true }).notNull(),
    minBuyout: bigint("min_buyout", { mode: "number" }).notNull(),
    avgBuyout: bigint("avg_buyout", { mode: "number" }),
    medianBuyout: bigint("median_buyout", { mode: "number" }),
    totalValue: numeric("total_value", { precision: 40, scale: 0 }),
    maxBuyout: bigint("max_buyout", { mode: "number" }),
    totalQuantity: bigint("total_quantity", { mode: "number" }).notNull(),
    numAuctions: integer("num_auctions"),
  },
  (t) => [
    index("idx_realm_snap_item_time").on(t.itemId, t.snapshotTime),
    index("idx_realm_snap_realm_time").on(t.connectedRealmId, t.regionId, t.snapshotTime),
    index("idx_realm_snapshot_time").on(t.snapshotTime),
  ],
);

// ─── Aggregated Tables ───────────────────────────────────────────────

// The catalog and removal of the corresponding SQL rows commit together.
export const historyFiles = pgTable("history_files", {
  source: text("source").notNull(),
  day: date("day").notNull(),
  digest: text("digest").notNull(),
  rows: integer("rows").notNull(),
  latest: jsonb("latest").$type<Record<string, string>>().notNull(),
}, (t) => [primaryKey({ columns: [t.source, t.day] })]);

export const realmHistoryBlocks = pgTable("realm_history_blocks", {
  regionId: text("region_id").notNull(),
  connectedRealmId: integer("connected_realm_id").notNull(),
  itemId: integer("item_id").notNull().references(() => items.id),
  day: date("day").notNull(),
  observations: jsonb("observations").notNull(),
}, (t) => [
  primaryKey({ columns: [t.regionId, t.connectedRealmId, t.itemId, t.day] }),
  index("idx_realm_history_blocks_item_day").on(t.itemId, t.day),
  index("idx_realm_history_blocks_day").on(t.day),
]);

// The SQL view expands packed days and includes still-unpacked observations.
export const realmHistory = pgView("realm_history", {
  id: bigint("id", { mode: "number" }).notNull(),
  connectedRealmId: integer("connected_realm_id").notNull(),
  regionId: text("region_id").notNull(),
  itemId: integer("item_id").notNull(),
  snapshotTime: timestamp("snapshot_time", { withTimezone: true }).notNull(),
  minBuyout: bigint("min_buyout", { mode: "number" }).notNull(),
  avgBuyout: bigint("avg_buyout", { mode: "number" }),
  medianBuyout: bigint("median_buyout", { mode: "number" }),
  maxBuyout: bigint("max_buyout", { mode: "number" }),
  totalQuantity: bigint("total_quantity", { mode: "number" }).notNull(),
  numAuctions: integer("num_auctions"),
  totalValue: numeric("total_value", { precision: 40, scale: 0 }),
  historyDay: date("history_day").notNull(),
}).existing();

export const commodityDaily = pgTable(
  "commodity_daily",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    date: date("date").notNull(),
    minPrice: bigint("min_price", { mode: "number" }),
    avgPrice: bigint("avg_price", { mode: "number" }),
    maxPrice: bigint("max_price", { mode: "number" }),
    avgQuantity: bigint("avg_quantity", { mode: "number" }),
    totalValue: numeric("total_value", { precision: 40, scale: 0 }),
    observedQuantity: numeric("observed_quantity", { precision: 40, scale: 0 }),
    sampleCount: integer("sample_count"),
    averageIsExact: boolean("average_is_exact").notNull().default(false),
  },
  (t) => [uniqueIndex("commodity_daily_region_item_date").on(t.regionId, t.itemId, t.date), index("idx_commodity_daily_date").on(t.date)],
);

export const realmDaily = pgTable(
  "realm_daily",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    connectedRealmId: integer("connected_realm_id").notNull(),
    regionId: text("region_id").notNull(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    date: date("date").notNull(),
    minBuyout: bigint("min_buyout", { mode: "number" }),
    avgBuyout: bigint("avg_buyout", { mode: "number" }),
    maxBuyout: bigint("max_buyout", { mode: "number" }),
    avgQuantity: bigint("avg_quantity", { mode: "number" }),
    totalValue: numeric("total_value", { precision: 40, scale: 0 }),
    observedQuantity: numeric("observed_quantity", { precision: 40, scale: 0 }),
    sampleCount: integer("sample_count"),
    averageIsExact: boolean("average_is_exact").notNull().default(false),
  },
  (t) => [
    uniqueIndex("realm_daily_realm_region_item_date").on(t.connectedRealmId, t.regionId, t.itemId, t.date),
    index("idx_realm_daily_date").on(t.date),
    index("idx_realm_daily_item_region_date").on(t.itemId, t.regionId, t.date),
  ],
);
