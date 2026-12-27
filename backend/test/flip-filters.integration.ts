import "./support/local-env";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "../src/db";
import { filterFlips, parseFlipFilters } from "../src/services/flip-filters";

const [HERB, ORE, HELM, UNKNOWN] = [1_900_094_001, 1_900_094_002, 1_900_094_003, 1_900_094_004];
const ids = [HERB, ORE, HELM, UNKNOWN];
beforeAll(async () => {
  await sql`DELETE FROM items WHERE id IN ${sql(ids)}`;
  await sql`INSERT INTO items (id, name, item_class, item_subclass, item_quality, inventory_type) VALUES
    (${HERB}, 'Test herb', 'Tradeskill', 'Herb', 1, 'Non-equippable'), (${ORE}, 'Test ore', 'Tradeskill', 'Metal & Stone', 2, NULL),
    (${HELM}, 'Test helm', 'Armor', 'Plate', 2, 'Head'), (${UNKNOWN}, 'Test thing', NULL, NULL, NULL, NULL)`;
});
afterAll(async () => { await sql`DELETE FROM items WHERE id IN ${sql(ids)}`; await sql.end(); });

const flips = [{ itemId: HERB, buyPrice: 10 }, { itemId: ORE, buyPrice: 500 }, { itemId: HELM, buyPrice: 90 }, { itemId: UNKNOWN, buyPrice: 5 }];
const kept = async (query: Record<string, string>) => {
  const { rows, choices } = await filterFlips(flips, parseFlipFilters(query));
  return { ids: rows.map((row) => row.itemId), choices };
};

test("each filter offers what the other filters leave", async () => {
  expect(await kept({})).toEqual({ ids, choices: {
    categories: [{ value: "Armor", count: 1 }, { value: "Tradeskill", count: 2 }, { value: "unknown", count: 1 }], subcategories: [],
    slots: [{ value: "Head", count: 1 }], rarities: [{ value: "1", count: 1 }, { value: "2", count: 2 }, { value: "unknown", count: 1 }],
  } });
  expect(await kept({ category: "Tradeskill", rarity: "2" })).toEqual({ ids: [ORE], choices: {
    categories: [{ value: "Armor", count: 1 }, { value: "Tradeskill", count: 1 }], subcategories: [{ value: "Metal & Stone", count: 1 }],
    slots: [], rarities: [{ value: "1", count: 1 }, { value: "2", count: 1 }],
  } });
  expect((await kept({ category: "unknown" })).ids).toEqual([UNKNOWN]);
  expect((await kept({ budget: "90" })).ids).toEqual([HERB, HELM, UNKNOWN]);
});

test("nonsense filters are refused", () => {
  expect(() => parseFlipFilters({ budget: "-5" })).toThrow("Invalid budget");
  expect(() => parseFlipFilters({ category: "x".repeat(101) })).toThrow("Invalid category");
});
