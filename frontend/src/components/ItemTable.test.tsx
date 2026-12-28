import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { ItemStats, ItemWithPrice } from "@/lib/api";

vi.mock("@/lib/game", async (original) => ({ ...await original<object>(), FOREVER: true }));
import ItemTable from "./ItemTable";

const item = (id: number, minPrice: number, vendorSell: number, typical: number | null = null): ItemWithPrice => ({
  id, name: `Item ${id}`, itemQuality: 1, qualityRank: null, isReagent: false, isCraftedOutput: false, marketType: "commodity", priceSource: "commodity",
  latestPrice: { minPrice, avgPrice: 300, medianPrice: 300, totalQuantity: 50, numAuctions: 7 }, regionLatestPrice: null, realmLatestPrice: null, vendorSell,
  stats: { typical, deviation: null, spark: [] } as unknown as ItemStats,
});
const show = (items: ItemWithPrice[]) => render(<ItemTable items={items} label="Items" sort={{ key: "price", direction: "desc" }} onSort={() => {}} href={({ id }) => `/items/${id}`} />);
const headings = () => screen.getAllByRole("columnheader").map((heading) => heading.textContent);
afterEach(cleanup);

test("a market without usual prices shows what its listings alone can say, in one table", () => {
  show(Array.from({ length: 40 }, (_, index) => item(index + 1, 200, index ? 100 : 250)));
  expect(screen.getAllByRole("table")).toHaveLength(1);
  expect(headings()).toEqual(["Watch", "Item", "Type", "Price", "Median", "Vendor pays", "Listed", "Auctions", "Listed value"]);
  const vendor = (row: number) => within(screen.getAllByRole("row")[row]).getAllByRole("cell")[5].firstElementChild;
  expect(vendor(1)).toHaveClass("text-positive");
  expect(vendor(2)).not.toHaveClass("text-positive");
});

test("the stand-ins give way once usual prices are known", () => {
  show([item(1, 200, 100, 220)]);
  expect(headings()).toEqual(["Watch", "Item", "Type", "Price", "Vendor pays", "Usual", "Listed"]);
});
