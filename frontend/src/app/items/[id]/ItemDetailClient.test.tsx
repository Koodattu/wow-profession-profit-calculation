import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
beforeEach(() => {
  state.history.mockReset();
  window.history.replaceState(null, "", "/items/271434");
  const pushState = window.history.pushState.bind(window.history);
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => { pushState(...args); window.dispatchEvent(new PopStateEvent("popstate")); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test.each([
  ["/craft-plan#plan-shopping", "craft plan"],
  ["/recipes/101?range=7d&realm=2&from=%2Fcraft-plan%23plan-recipes", "recipe"],
  ["/items?q=herb&page=2", "market"],
  ["/flipping?minSpread=50", "flips"],
])("item inspection returns to its originating view: %s", async (from, label) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(item)));
  render(await ItemDetailPage({ params: Promise.resolve({ id: String(item.id) }), searchParams: Promise.resolve({ from }) }));
  expect(screen.getByRole("link", { name: `← Back to ${label}` })).toHaveAttribute("href", from);
});

test.each(["https://other.test", "//other.test", "/recipes/101/../../other", "/craft-plan?from=other"])("unsafe or unsupported item return context falls back to Market: %s", async (from) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(item)));
  render(await ItemDetailPage({ params: Promise.resolve({ id: String(item.id) }), searchParams: Promise.resolve({ from }) }));
  expect(screen.getByRole("link", { name: "← Back to market" })).toHaveAttribute("href", "/items");
});

test("loads history only when requested and offers daily figures for items professions do not use", () => {
  state.history.mockReturnValue({ status: "ready", connectedRealmId: 1, prices: [] });
  render(<ItemDetailClient item={item} />);
  expect(state.history).not.toHaveBeenCalled();
  expect(screen.getByText("Current gear offers")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Price history" }));
  expect(state.history).toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Price history · EU realms" })).toBeVisible();
  expect(within(screen.getByRole("group", { name: "History range" })).getAllByRole("button").map((button) => button.textContent)).toEqual(["6m", "1y", "All"]);
  expect(screen.getByText(/Daily prices show up here after two days/)).toBeVisible();
  expect(screen.getByText("Current gear offers")).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Buyout listings" }));
  expect(screen.getByText("Current gear offers")).toBeVisible();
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
