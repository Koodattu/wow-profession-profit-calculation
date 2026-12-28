import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MarketPoint, MarketType } from "@/lib/api";
import { money } from "@/test/money";
import EconomyClient from "./EconomyClient";

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); },
    () => window.location.search,
  )) };
});

const type = (category: string | null, value: number, more: Partial<MarketType> = {}): MarketType =>
  ({ category, value, units: 1234, items: 12, traded: null, change7d: 0.1, change30d: null, spark: [1, 2], ...more });
const point = (day: string, value: number): MarketPoint => ({ day, value, units: 5000, items: 20, traded: 10_000 });
let totals: { points: MarketPoint[]; types: MarketType[] };
let tokens: { time: string; price: number }[] = [];
const requests: URL[] = [];

beforeEach(() => {
  requests.length = 0;
  totals = { points: [point("2026-12-24", 2e10), point("2026-12-25", 3e10)], types: [type("Consumable", 1e10), type("Tradeskill", 2e10), type(null, 5e6)] };
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname === "/api/market/token") return Response.json(tokens);
    requests.push(url);
    const children = url.searchParams.get("category") === "Tradeskill" ? [type("Tradeskill", 1.5e10, { subcategory: "Herb" }), type("Tradeskill", 5e9, { subcategory: "Cloth" })] : [];
    return Response.json({ ...totals, types: [...totals.types, ...children] });
  }));
  window.history.replaceState(null, "", "/economy");
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => { replaceState(...args); window.dispatchEvent(new PopStateEvent("popstate")); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const rows = () => within(screen.getByRole("region", { name: "Types of items" })).getAllByRole("button", { pressed: undefined }).filter((button) => button.closest("tbody")).map((button) => button.textContent);

test("types are ordered by listed value and open into their subtypes", async () => {
  render(<EconomyClient />);
  await screen.findByRole("button", { name: "Tradeskill" });
  expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ type: "commodity" });
  expect(rows()).toEqual(["Tradeskill", "Consumable", "Unknown"]);
  expect(within(screen.getByRole("button", { name: "Tradeskill" }).closest("tr")!).getByText(money("2Mg"))).toBeVisible();
  expect(screen.getByRole("heading", { name: "Commodities" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Tradeskill" }));
  await screen.findByRole("button", { name: "Herb" });
  expect(rows()).toEqual(["Tradeskill", "Herb", "Cloth", "Consumable", "Unknown"]);
  fireEvent.click(screen.getByRole("button", { name: "Herb" }));
  await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ type: "commodity", category: "Tradeskill", subcategory: "Herb" }));
  expect(screen.getByRole("heading", { name: "Herb" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Show items" })).toHaveAttribute("href", "/items?type=commodity&category=Tradeskill&subcategory=Herb");
  // Choosing the open type again goes back to the whole market.
  fireEvent.click(screen.getByRole("button", { name: "Herb" }));
  fireEvent.click(screen.getByRole("button", { name: "Tradeskill" }));
  expect(window.location.search).toBe("");
});

test("the token has a chart once two prices are recorded", async () => {
  tokens = [{ time: "2026-12-25T10:00:00.000Z", price: 3e9 }];
  const view = render(<EconomyClient />);
  await screen.findByRole("heading", { name: "Units listed" });
  expect(screen.queryByRole("heading", { name: "WoW Token" })).toBeNull();
  view.unmount();
  tokens = [...tokens, { time: "2026-12-25T11:00:00.000Z", price: 3.1e9 }];
  render(<EconomyClient />);
  expect(await screen.findByRole("heading", { name: "WoW Token" })).toBeVisible();
  tokens = [];
});

test("one day of totals is shown as figures, not as a chart", async () => {
  totals.points = [point("2026-12-25", 3e10)];
  render(<EconomyClient />);
  expect(await screen.findByText("The charts need a second day of prices.")).toBeVisible();
  expect(screen.getByText(money("3Mg"))).toBeVisible();
});
