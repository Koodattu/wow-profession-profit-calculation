import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Item } from "@/lib/api";

const state = vi.hoisted(() => ({ history: vi.fn() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); },
    () => window.location.search,
  )) };
});
vi.mock("@/features/item-detail", async (original) => ({ ...await original<typeof import("@/features/item-detail")>(), useItemDetail: state.history }));
vi.mock("@/lib/selected-realm", () => ({ useSelectedRealm: () => ({ status: "ready", selectedId: 1, options: [{ id: 1, label: "Kazzak" }] }) }));
vi.mock("./GearMarket", () => ({ default: () => <div>Current gear offers</div> }));
vi.mock("@/app/HistoryLineChart", () => ({ default: () => <div>History chart</div> }));
import ItemDetailClient from "./ItemDetailClient";
import ItemDetailPage from "./page";

const item: Item = { id: 271434, name: "Venom Rite Mantle", itemQuality: 4, qualityRank: null, isReagent: false, isCraftedOutput: false, marketType: "realm", itemClass: "Armor", itemSubclass: "Cloth", inventoryType: "Shoulder" };
const insights = { stats: null, sales: null, reversion: null, vendorSell: null, vendorBuy: null, ranks: [], craftedBy: [], usedIn: [] };
const NO_LISTINGS = { observedAt: null, items: {} };
beforeEach(() => {
  state.history.mockReset().mockReturnValue({ status: "ready", connectedRealmId: 1, prices: [] });
  vi.stubGlobal("fetch", vi.fn(async (input: string) => Response.json(new URL(input).pathname.endsWith("/insights") ? insights : input.includes("/depth?") ? NO_LISTINGS : item)));
  window.history.replaceState(null, "", "/items/271434");
  const pushState = window.history.pushState.bind(window.history);
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => { pushState(...args); window.dispatchEvent(new PopStateEvent("popstate")); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test.each([
  ["/craft-plan#plan-shopping", "Craft plan"],
  ["/recipes/101?range=7d&realm=2&from=%2Fcraft-plan%23plan-recipes", "Recipe"],
  ["/items?q=herb&page=2", "Market"],
  ["/flipping?minSpread=50", "Flips"],
])("item inspection returns to its originating view: %s", async (from, label) => {
  render(await ItemDetailPage({ params: Promise.resolve({ id: String(item.id) }), searchParams: Promise.resolve({ from }) }));
  expect(screen.getByRole("link", { name: `← ${label}` })).toHaveAttribute("href", from);
});

test.each(["https://other.test", "//other.test", "/recipes/101/../../other", "/craft-plan?from=other"])("unsafe or unsupported item return context falls back to Market: %s", async (from) => {
  render(await ItemDetailPage({ params: Promise.resolve({ id: String(item.id) }), searchParams: Promise.resolve({ from }) }));
  expect(screen.getByRole("link", { name: "← Market" })).toHaveAttribute("href", "/items");
});

test("shows listings and history together, with daily figures for items professions do not use", () => {
  render(<ItemDetailClient item={item} />);
  expect(screen.getByText("Current gear offers")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Price history · EU realms" })).toBeVisible();
  expect(within(screen.getByRole("group", { name: "History range" })).getAllByRole("button").map((button) => button.textContent)).toEqual(["6m", "1y", "All"]);
  expect(screen.getByText(/Daily prices show up here after two days/)).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Crafting" })).toBeNull();
});

test("keeps a commodity's latest price visible even with only one observation", () => {
  state.history.mockReturnValue({ status: "ready", connectedRealmId: 1, prices: [{ time: "2026-09-16T12:00:00Z", min_price: 10000, avg_price: 20000, median_price: null, max_price: 30000, total_quantity: 17 }] });
  render(<ItemDetailClient item={{ ...item, marketType: "commodity", isReagent: true }} />);
  expect(screen.getByRole("heading", { name: "Price history · EU commodities" })).toBeVisible();
  expect(screen.getByText("1g")).toBeVisible();
  expect(screen.getByText("17")).toBeVisible();
  expect(screen.queryByText("Current gear offers")).toBeNull();
  expect(screen.queryByText("History chart")).toBeNull();
});

test("does not mislabel a loading history request as missing data", () => {
  state.history.mockReturnValue({ status: "loading", connectedRealmId: 1, prices: [] });
  render(<ItemDetailClient item={{ ...item, marketType: "commodity" }} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading price history");
  expect(screen.queryByText("No price history to chart yet")).toBeNull();
});

test("a recipe that makes something else is linked instead of priced", async () => {
  vi.mocked(fetch).mockImplementation(async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname.endsWith("/insights")) return Response.json({ ...insights, craftedBy: [{ recipeId: 7, recipeName: "Prospecting", professionName: "Jewelcrafting", outputItemId: null, itemQuality: 1 }] });
    if (pathname.endsWith("/depth")) return Response.json(NO_LISTINGS);
    if (pathname.endsWith("/history")) return Response.json({ recipeId: 7, range: "30d", scenarios: [] });
    return Response.json({ recipeId: 7, recipeName: "Prospecting", professionId: 5, professionName: "Jewelcrafting", qualityTierType: "none",
      scenarios: [{ scenarioKey: "x", reagentRank: 1, outputRank: 1, cost: { totalCost: 100, reagents: [] }, outputItemId: 999, outputItemName: "Other gem", outputItemQuality: 1, outputQuantity: 1, outputUnitPrice: 1, outputTotalPrice: 1, profit: 1 }] });
  });
  render(<ItemDetailClient item={{ ...item, marketType: "commodity", isCraftedOutput: true }} />);
  expect(await screen.findByRole("heading", { name: "Crafted by" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Prospecting" })).toHaveAttribute("href", "/recipes/7");
  expect(screen.queryByRole("heading", { name: "Crafting" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Material prices" })).toBeNull();
});
