import { sql, type SQL } from "drizzle-orm";
import { ACTIVE_REGIONS, DEFAULT_REGION } from "../config/regions";
import { db } from "../db";
import { items, professions } from "../db/schema";
import { isDatabaseId } from "../routes/validation";
import { currentMarketFilterQuery, getCurrentItemMarkets } from "./current-market";
import { MAX_ITEM_EXPANSION } from "./item-expansion-data";
import { catalogItem } from "./item-catalog";
import { withIcon } from "./item-summaries";
import { getMarketAnalytics, type ItemStats } from "./market-analytics";
import { getSales } from "./sales";

const sorts = {
  "name-asc": sql`i.name ASC, i.id ASC`,
  "name-desc": sql`i.name DESC, i.id ASC`,
  "price-asc": sql`quote.min_price ASC NULLS LAST, i.name ASC, i.id ASC`,
  "price-desc": sql`quote.min_price DESC NULLS LAST, i.name ASC, i.id ASC`,
  "quantity-asc": sql`quote.quantity ASC NULLS LAST, i.name ASC, i.id ASC`,
  "quantity-desc": sql`quote.quantity DESC NULLS LAST, i.name ASC, i.id ASC`,
};

// Statistics live in memory, so these orders are applied after the filters.
const statSorts = {
  turnover: "turnover", sold: "movedPerDay", day: "change1d", week: "change7d", month: "change30d", quarter: "change90d",
  usual: "deviation", supply: "supplyChange", sellrate: "sellRate",
} as const satisfies Record<string, keyof ItemStats | "sellRate">;

function parseSort(sort: string) {
  const [name, direction] = sort.split("-");
  if (name && Object.hasOwn(statSorts, name) && (direction === "asc" || direction === "desc")) {
    return { stat: statSorts[name as keyof typeof statSorts], direction };
  }
  if (!Object.hasOwn(sorts, sort)) throw new Error("Invalid sort order");
  return { sql: sorts[sort as keyof typeof sorts] };
}

export function parseItemFilters(query: Record<string, string>) {
  const filters: SQL[] = [];
  const region = query.region || DEFAULT_REGION;
  const type = query.type || "all";
  const search = (query.search || "").trim();
  const sort = query.sort || "name-asc";
  const order = parseSort(sort);
  if (!ACTIVE_REGIONS.includes(region)) throw new Error("Unknown region");
  if (!["all", "commodity", "realm", "gear", "reagent", "crafted"].includes(type)) throw new Error("Invalid item type");
  if (search.length > 100) throw new Error("Search must be 100 characters or fewer");
  if (query.searchMode && !["contains", "exact"].includes(query.searchMode)) throw new Error("Invalid search mode");
  if (search) {
    const nameMatch = query.searchMode === "exact"
      ? sql`lower(i.name) = lower(${search})`
      : sql`i.name ILIKE ${`%${search.replace(/[%_\\]/g, "\\$&")}%`}`;
    filters.push(/^\d+$/.test(search) && isDatabaseId(Number(search)) ? sql`(${nameMatch} OR i.id = ${Number(search)})` : nameMatch);
  }
  if (query.ids !== undefined) {
    const ids = query.ids.split(",");
    if (ids.length > 200 || ids.some((id) => !/^\d+$/.test(id) || !isDatabaseId(Number(id)))) throw new Error("Provide between 1 and 200 valid item IDs");
    filters.push(sql`i.id IN (${sql.join(ids.map((id) => sql`${Number(id)}`), sql`, `)})`);
  }
  if (type === "commodity") filters.push(sql`i.market_type = 'commodity'`);
  if (type === "realm" || type === "gear") filters.push(sql`i.market_type = 'realm'`);
  const usage = query.usage || (type === "reagent" || type === "crafted" ? type : "all");
  if (!["all", "reagent", "crafted"].includes(usage)) throw new Error("Invalid crafting use");
  if (usage === "reagent") filters.push(sql`i.is_reagent = true`);
  if (usage === "crafted") filters.push(sql`i.is_crafted_output = true`);

  for (const [key, column] of [["category", sql`i.item_class`], ["subcategory", sql`i.item_subclass`], ["slot", sql`i.inventory_type`]] as const) {
    const value = query[key];
    if (!value) continue;
    if (value.length > 100) throw new Error(`${key} must be 100 characters or fewer`);
    filters.push(value === "unknown" ? sql`${column} IS NULL` : sql`${column} = ${value}`);
  }
  function integer(key: string, max = Number.MAX_SAFE_INTEGER) {
    const raw = query[key];
    if (raw === undefined || raw === "") return undefined;
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value > max) throw new Error(`Invalid ${key}`);
    return value;
  }
  const connectedRealmId = integer("connectedRealmId", 2147483647);
  if (connectedRealmId !== undefined && !isDatabaseId(connectedRealmId)) throw new Error("Invalid connected realm ID");
  if (query.expansion === "unknown") filters.push(sql`NOT EXISTS (SELECT 1 FROM item_expansions e WHERE e.item_id = i.id)`);
  else if (query.expansion) {
    const expansion = integer("expansion", MAX_ITEM_EXPANSION);
    if (!expansion || String(expansion) !== query.expansion) throw new Error("Invalid expansion");
    filters.push(sql`EXISTS (SELECT 1 FROM item_expansions e WHERE e.item_id = i.id AND e.expansion = ${expansion})`);
  }
  const profession = integer("profession", 2147483647);
  if (profession !== undefined) {
    if (!isDatabaseId(profession)) throw new Error("Invalid profession");
    // Catalog reagent links plus every output rank, without multiplying rows.
    filters.push(sql`EXISTS (
      SELECT 1 FROM item_professions ip WHERE ip.item_id = i.id AND ip.profession_id = ${profession}
      UNION ALL SELECT 1 FROM recipes r WHERE r.output_item_id = i.id AND r.profession_id = ${profession}
      UNION ALL SELECT 1 FROM recipe_output_qualities oq JOIN recipes r ON r.id = oq.recipe_id
        WHERE oq.item_id = i.id AND r.profession_id = ${profession}
    )`);
  }
  if (query.rarity === "unknown") filters.push(sql`i.item_quality IS NULL`);
  else {
    const rarity = integer("rarity", 8);
    if (rarity !== undefined) filters.push(sql`i.item_quality = ${rarity}`);
  }
  if (query.rank === "none") filters.push(sql`i.quality_rank IS NULL`);
  else {
    const rank = integer("rank", 5);
    if (rank !== undefined) {
      if (rank === 0) throw new Error("Invalid rank");
      filters.push(sql`i.quality_rank = ${rank}`);
    }
  }
  let needsQuotes = /^(price|quantity|usual)-/.test(sort);
  const availability = query.availability || "all";
  if (!["all", "listed", "unlisted"].includes(availability)) throw new Error("Invalid availability");
  if (availability !== "all") {
    needsQuotes = true;
    filters.push(availability === "listed"
      ? sql`quote.min_price IS NOT NULL AND quote.quantity > 0`
      : sql`(quote.min_price IS NULL OR quote.quantity = 0)`);
  }
  for (const [minKey, maxKey, column] of [
    ["minPrice", "maxPrice", sql`quote.min_price`],
    ["minQuantity", "maxQuantity", sql`quote.quantity`],
  ] as const) {
    const min = integer(minKey);
    const max = integer(maxKey);
    if (min !== undefined && max !== undefined && min > max) throw new Error(`${minKey} must not exceed ${maxKey}`);
    if (min !== undefined) { filters.push(sql`${column} >= ${min}`); needsQuotes = true; }
    if (max !== undefined) { filters.push(sql`${column} <= ${max}`); needsQuotes = true; }
  }
  const page = integer("page") ?? 1;
  const limit = integer("limit") ?? 50;
  return { region, connectedRealmId, search, filters, needsQuotes, commodityOnly: type === "commodity", order,
    tradedOnly: query.traded === "true",
    page: Math.min(5000, Math.max(1, page)), limit: Math.min(200, Math.max(1, limit)) };
}

export async function browseItems(query: ReturnType<typeof parseItemFilters>) {
  const [analytics, sales] = await Promise.all([getMarketAnalytics(query.region), getSales(query.region)]);
  const quoteJoin = query.needsQuotes
    ? sql`LEFT JOIN (${currentMarketFilterQuery(query.region, query.connectedRealmId, query.commodityOnly)}) quote ON quote.item_id = i.id`
    : sql``;
  const from = sql`FROM items i ${quoteJoin} WHERE ${query.filters.length ? sql.join(query.filters, sql` AND `) : sql`true`}`;
  // Counts, matching rows and displayed quotes must agree during market refreshes.
  return db.transaction(async (tx) => {
    const { order } = query;
    let matches: number[] | null = null;
    if (order.stat || query.tradedOnly) {
      const rows = await tx.execute<{ id: number; price: string | null }>(sql`SELECT i.id, ${query.needsQuotes ? sql`quote.min_price` : sql`NULL`} AS price ${from} ORDER BY ${order.sql ?? sorts["name-asc"]}`);
      matches = rows.map((row) => row.id);
      if (query.tradedOnly) matches = matches.filter((id) => analytics?.stats.get(id)?.steady);
      if (order.stat) {
        const { stat, direction } = order;
        const prices = new Map(rows.map((row) => [row.id, Number(row.price)]));
        const value = (id: number) => {
          const stats = analytics?.stats.get(id);
          if (stat === "sellRate") return sales.items.get(id)?.sellRate ?? null;
          if (stat === "movedPerDay") return stats?.movedPerDay ?? sales.items.get(id)?.soldPerDay ?? null;
          // A realm's own price is what its players compare with the usual one.
          if (stat === "deviation" && stats?.market === "realm") return prices.get(id) && stats.typical ? prices.get(id)! / stats.typical - 1 : null;
          return stats?.[stat] ?? null;
        };
        // Items without this figure follow by how many are listed, so a new market does not open on an alphabet.
        const listed = (id: number) => analytics?.stats.get(id)?.quantity ?? 0;
        const sign = direction === "asc" ? 1 : -1;
        matches.sort((a, b) => {
          const left = value(a);
          const right = value(b);
          if (left === null && right === null) return listed(b) - listed(a);
          return left === null || right === null ? Number(left === null) - Number(right === null) : sign * (left - right);
        });
      }
    }
    const total = matches?.length
      ?? (await tx.execute<{ total: number }>(sql`SELECT count(*)::int AS total ${from}`))[0]?.total ?? 0;
    const totalPages = Math.ceil(total / query.limit);
    const page = Math.min(query.page, Math.max(1, totalPages));
    const offset = (page - 1) * query.limit;
    const pageIds = matches?.slice(offset, offset + query.limit);
    const source = pageIds
      ? sql`FROM items i JOIN unnest(${sql.param(pageIds)}::int[]) WITH ORDINALITY AS page(id, position) ON page.id = i.id ORDER BY page.position`
      : sql`${from} ORDER BY ${order.sql!} LIMIT ${query.limit} OFFSET ${offset}`;
    const rows = await tx.execute<Omit<typeof items.$inferSelect, "metadataStatus" | "metadataUpdatedAt">>(sql`
      SELECT i.id, i.name, i.item_quality AS "itemQuality", i.quality_rank AS "qualityRank",
        i.is_reagent AS "isReagent", i.is_crafted_output AS "isCraftedOutput", i.market_type AS "marketType",
        i.item_class AS "itemClass", i.item_subclass AS "itemSubclass", i.inventory_type AS "inventoryType"
      ${source}
    `);
    const markets = await getCurrentItemMarkets(query.region, rows.map(row => row.id), query.connectedRealmId, query.commodityOnly, tx);
    return {
      items: rows.map(item => {
        const market = markets.get(item.id);
        return { ...withIcon(item), vendorSell: catalogItem(item.id)?.vendorSell || null, stats: analytics?.stats.get(item.id) ?? null, sales: sales.items.get(item.id) ?? null, priceSource: market?.priceSource ?? null, latestPrice: market?.currentQuote ?? null,
          regionLatestPrice: market?.commodityQuote ?? market?.euRealmBenchmark ?? null,
          realmLatestPrice: market?.selectedRealmQuote ?? null };
      }), total, page, totalPages,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function getItemFilterOptions() {
  const [metadata, catalogProfessions] = await Promise.all([
    db.selectDistinct({ category: items.itemClass, subcategory: items.itemSubclass, slot: items.inventoryType }).from(items),
    db.select({ id: professions.id, name: professions.name, expansion: professions.expansion }).from(professions).orderBy(professions.name),
  ]);
  const categories = new Map<string, Set<string>>();
  const slots = new Set<string>();
  for (const row of metadata) {
    if (row.category) {
      const subcategories = categories.get(row.category) ?? new Set<string>();
      if (row.subcategory) subcategories.add(row.subcategory);
      categories.set(row.category, subcategories);
    }
    if (row.slot && !["Non-equippable", "NON_EQUIP"].includes(row.slot)) slots.add(row.slot);
  }
  return { categories: [...categories].sort(([a], [b]) => a.localeCompare(b)).map(([name, values]) => ({ name, subcategories: [...values].sort() })),
    slots: [...slots].sort(), professions: catalogProfessions };
}
