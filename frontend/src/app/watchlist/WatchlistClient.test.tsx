import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { selectedRealm } from "@/lib/selected-realm";
import { watchlist } from "@/lib/watchlist";
import { stats, summary } from "@/test/market-rows";
import WatchlistClient from "./WatchlistClient";

const KEY = "copper-watchlist-v1";
const store = (items: unknown[]) => { localStorage.setItem(KEY, JSON.stringify({ version: 1, items })); window.dispatchEvent(new StorageEvent("storage", { key: KEY })); };
const requests: URL[] = [];

beforeEach(async () => {
  requests.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname === "/api/realms") return Response.json([{ connected_realm_id: 1, realms: [{ id: 1, name: "Realm 1", slug: "realm-1" }] }]);
    requests.push(url);
    const ids = url.searchParams.get("ids")!.split(",").map(Number);
    return Response.json({ total: ids.length, page: 1, totalPages: 1, items: ids.map((id) => ({
      ...summary(id, `Item ${id}`), marketType: "commodity", latestPrice: { minPrice: id * 10000, totalQuantity: 5 }, stats: stats(id, { price: id * 10000, turnover: id }) })) });
  }));
  await selectedRealm.retry(); selectedRealm.select(1);
  watchlist.initialize();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

test("an empty list explains how to fill it and asks for no prices", async () => {
  act(() => store([]));
  render(<WatchlistClient />);
  expect(await screen.findByRole("link", { name: "Find items" })).toHaveAttribute("href", "/items");
  expect(requests).toHaveLength(0);
});

test("prices at or below the target are flagged, and a new target is saved exactly", async () => {
  act(() => store([{ itemId: 2, target: 20000 }, { itemId: 3, target: null }]));
  render(<WatchlistClient />);
  await screen.findByRole("link", { name: "Item 2" });
  expect(requests[0].searchParams.get("ids")).toBe("2,3");
  expect(screen.getAllByText("Reached")).toHaveLength(1);
  const target = screen.getByRole("textbox", { name: "Buy Item 3 below, in gold" });
  fireEvent.change(target, { target: { value: "abc" } }); fireEvent.blur(target);
  expect(target).toHaveAttribute("aria-invalid", "true");
  fireEvent.change(target, { target: { value: "3,5" } }); fireEvent.blur(target);
  await waitFor(() => expect(screen.getAllByText("Reached")).toHaveLength(2));
  expect(JSON.parse(localStorage.getItem(KEY)!).items).toEqual([{ itemId: 2, target: 20000 }, { itemId: 3, target: 35000 }]);
});

test("removing the star takes the item off the list", async () => {
  act(() => store([{ itemId: 2, target: null }, { itemId: 3, target: null }]));
  render(<WatchlistClient />);
  await screen.findByRole("link", { name: "Item 2" });
  fireEvent.click(screen.getAllByRole("button", { pressed: true })[0]); // highest turnover first
  await waitFor(() => expect(screen.queryByRole("link", { name: "Item 3" })).toBeNull());
  expect(screen.getByRole("link", { name: "Item 2" })).toBeVisible();
});
