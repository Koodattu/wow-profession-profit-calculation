import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Item, RecipeProfitResult } from "@/lib/api";
import { selectedRealm } from "@/lib/selected-realm";
import RecipeDetailClient from "./RecipeDetailClient";

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); },
    () => window.location.search,
  )) };
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const recipe: RecipeProfitResult = {
  recipeId: 101, recipeName: "Five potions", professionId: 1, professionName: "Alchemy",
  qualityTierType: "2rank", affectedByMulticraft: true, affectedByResourcefulness: true,
  scenarios: [{ scenarioKey: "rank:1:1", reagentRank: 1, outputRank: 1,
    cost: { totalCost: 60000, reagents: [{ slotIndex: 0, itemId: 11, itemName: "Test herb",
      itemQuality: 1, quantity: 3, unitPrice: 20000, totalPrice: 60000 }] },
    outputItemId: 21, outputItemName: "Test potion", outputItemQuality: 1,
    outputQuantity: 5, outputUnitPrice: 20000, outputTotalPrice: 100000, profit: 40000 }],
};

const potion: Item = { id: 21, name: "Test potion", itemQuality: 1, qualityRank: null, isReagent: false, isCraftedOutput: true, marketType: "commodity", itemClass: "Consumable", itemSubclass: "Potion", inventoryType: null };
const requested: string[] = [];
const hours = [0, 1, 2, 3, 4, 5].map((index) => new Date(Date.UTC(2026, 9, 3, 12 - index)).toISOString());

beforeEach(async () => {
  requested.length = 0;
  window.history.replaceState(null, "", "/recipes/101?range=7d");
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    requested.push(url.pathname + url.search);
    if (url.pathname === "/api/realms") return Response.json([{ connected_realm_id: 2, realms: [{ id: 2, name: "Test realm", slug: "test-realm" }] }]);
    if (url.pathname === "/api/crafting/recipes/101") return Response.json(recipe);
    if (url.pathname === "/api/crafting/recipes/101/history") return Response.json({ recipeId: 101, range: "7d", scenarios: [{ scenarioKey: "rank:1:1", points: hours.map((time) => ({ time, cost: 50000, output: 20000, outputQuantity: 9 })) }] });
    if (url.pathname === "/api/items/21") return Response.json(potion);
    // Newest first, as the server sends them.
    if (url.pathname.endsWith("/prices")) return Response.json([20000, 18000, 17000, 16000, 14000, 10000].map((min_price, index) => ({ time: hours[index], resolution: "hourly", min_price, avg_price: min_price, median_price: min_price, total_quantity: 9 })));
    if (url.pathname === "/api/items/depth") return Response.json({ observedAt: null, items: { 21: { levels: [[20000, 5], [24000, 10]], listed: 15 } } });
    if (url.pathname === "/api/crafting/uses/21") return Response.json([{ item: potion, recipeId: 102, recipeName: "Cauldron", professionName: "Alchemy", quantity: 1, worth: 35000, soldPerDay: 3 }]);
    if (url.pathname === "/api/items/21/insights") return Response.json({ stats: null, sales: { soldPerDay: 40, sellRate: null, hours: null }, reversion: null, vendorSell: null, vendorBuy: null, ranks: [],
      craftedBy: [{ recipeId: 101, recipeName: "Five potions", professionName: "Alchemy", outputItemId: 21, itemQuality: 1 }],
      usedIn: [{ recipeId: 102, recipeName: "Cauldron", professionName: "Alchemy", outputItemId: 22, itemQuality: 1 }] });
    throw new Error(`Unexpected request: ${input}`);
  }));
  await selectedRealm.retry();
  selectedRealm.select(2);
});

test("plan inspection returns to saved choices and ingredient links retain the recipe context", async () => {
  render(<RecipeDetailClient recipeId={101} returnTo="/craft-plan#plan-recipes" />);
  expect(await screen.findByRole("link", { name: "← Craft plan" })).toHaveAttribute("href", "/craft-plan#plan-recipes");
  const materials = screen.getAllByRole("link", { name: "Test herb" });
  expect(materials).toHaveLength(2);
  for (const element of materials) {
    const link = new URL(element.getAttribute("href")!, "https://copper.test");
    const back = new URL(link.searchParams.get("from")!, "https://copper.test");
    expect(back.pathname).toBe("/recipes/101");
    expect(back.searchParams.get("range")).toBe("7d");
    expect(back.searchParams.get("realm")).toBe("2");
    expect(link.searchParams.get("realm")).toBe("2");
    expect(back.searchParams.get("from")).toBe("/craft-plan#plan-recipes");
  }
});

async function crafting() {
  const table = await screen.findByRole("table", { name: "R1 materials cost and profit" });
  return within(table).getAllByRole("row").map((row) => row.textContent);
}
const RECEIPT = ["3×Test herb6g2g each", "Materials6g1g 20s each", "Sells for ×510g2g each", "Auction cut−50s", "Profit58% margin+3g 50s"];

test("a recipe adds up from materials to profit, beside what each material cost and how the result sells", async () => {
  render(<RecipeDetailClient recipeId={101} />);
  expect(await crafting()).toEqual(RECEIPT);
  // Doubled over the range, from the oldest price to the newest.
  expect(await screen.findByText("+100%")).toBeVisible();
  expect(screen.getByText("Usually 1g to 2g")).toBeVisible();
  expect(requested).toContain("/api/items/11/prices?region=eu&range=7d&connectedRealmId=2");
  expect(await screen.findByText("Sold a day")).toBeVisible();
  expect(screen.getByRole("link", { name: "Cauldron" })).toHaveAttribute("href", "/recipes/102");
  expect(screen.queryByText("Crafted by")).toBeNull();
  expect(await screen.findByText("Materials for one")).toBeVisible();
  // Five at 2g and five at 2g 40s.
  expect(within(await screen.findByRole("table", { name: "Price by amount" })).getAllByRole("row")[1].textContent).toBe("102g 20s22g");
  expect(await screen.findByText("Worth each")).toBeVisible();
  expect(screen.getByRole("link", { name: "Cauldron" }).closest("li")).toHaveTextContent("3g 50s");
});

test("the page of a crafted item shows the same crafting, prices and uses as the page of its recipe", async () => {
  const { default: ItemDetailClient } = await import("@/app/items/[id]/ItemDetailClient");
  const outline = async () => {
    await crafting();
    await screen.findByText("Materials for one");
    await screen.findByText("Usually 1g to 2g");
    await screen.findByText("Sold a day");
    return screen.getAllByRole("heading").slice(1).map((heading) => heading.textContent);
  };
  const recipePage = render(<RecipeDetailClient recipeId={101} />);
  const expected = await outline();
  expect(expected).toEqual(["Crafting", "Price history · EU commodities", "Lowest listing", "Material prices", "Buying several", "Used in 1 recipe"]);
  recipePage.unmount();
  render(<ItemDetailClient item={potion} />);
  expect(await outline()).toEqual(expected);
  expect(await crafting()).toEqual(RECEIPT);
});

test("a recipe that makes no item still shows what it takes", async () => {
  const enchant = structuredClone(recipe);
  Object.assign(enchant.scenarios[0], { outputItemId: null, outputItemName: null, outputTotalPrice: null, outputUnitPrice: null, outputQuantity: 1, profit: null });
  const answer = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input) => String(input).includes("/api/crafting/recipes/101?") ? Response.json(enchant) : answer(input));
  render(<RecipeDetailClient recipeId={101} />);
  expect(await crafting()).toEqual(["3×Test herb6g2g each", "Materials6g"]);
  expect(screen.getByRole("heading", { name: "Material prices" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Price history" })).toBeNull();
});

test.each(["https://other.test", "//other.test", "/craft-plan/other", "/professions/2", "/professions/1/../2"])("rejects unsupported recipe return context %s", async (returnTo) => {
  render(<RecipeDetailClient recipeId={101} returnTo={returnTo} />);
  expect(await screen.findByRole("link", { name: "← Alchemy" })).toHaveAttribute("href", "/professions/1");
});

test("a recipe can add a whole number of crafts without confusing them with output items", async () => {
  localStorage.removeItem("copper-craft-plan-v1");
  render(<RecipeDetailClient recipeId={101} />);
  fireEvent.change(await screen.findByRole("spinbutton", { name: "Crafts to add" }), { target: { value: "3" } });
  fireEvent.click(await screen.findByRole("button", { name: "Add R1 materials to plan" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Added 3 crafts");
  expect(JSON.parse(localStorage.getItem("copper-craft-plan-v1")!).entries).toEqual([
    { recipeId: 101, scenarioKey: "rank:1:1", crafts: 3 },
  ]);
  expect(screen.getByText(/15 output items/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Add R1 materials to plan" }));
  expect(JSON.parse(localStorage.getItem("copper-craft-plan-v1")!).entries).toEqual([
    { recipeId: 101, scenarioKey: "rank:1:1", crafts: 6 },
  ]);
  fireEvent.change(screen.getByRole("spinbutton", { name: "Crafts to add" }), { target: { value: "10000" } });
  fireEvent.click(screen.getByRole("button", { name: "Add R1 materials to plan" }));
  expect(screen.getByRole("alert")).toHaveTextContent("exceed 10,000 crafts");
  expect(JSON.parse(localStorage.getItem("copper-craft-plan-v1")!).entries[0].crafts).toBe(6);
  fireEvent.change(screen.getByRole("spinbutton", { name: "Crafts to add" }), { target: { value: "1.5" } });
  expect(screen.getByRole("button", { name: "Add R1 materials to plan" })).toBeDisabled();
});
