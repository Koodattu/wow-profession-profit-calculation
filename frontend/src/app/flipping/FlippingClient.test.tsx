import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CommodityFlips, DipRow, RealmFlip } from "@/lib/api";
import { selectedRealm } from "@/lib/selected-realm";
import { money } from "@/test/money";
import { stats, summary } from "@/test/market-rows";
import FlippingClient from "./FlippingClient";

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); },
    () => window.location.search,
  )) };
});

const dip = (id: number, name: string, profit: number): DipRow => ({ item: summary(id, name), stats: stats(id), buyPrice: 10000, sellPrice: 20000, units: 10, profitPerUnit: 9000, roi: 0.9, profit, rate: 0.79 });
const commodities: CommodityFlips = {
  dips: [dip(1, "Small dip", 10000), dip(2, "Large dip", 90000)],
  spikes: [{ item: summary(3, "Spiked ore"), stats: stats(3, { price: 30000 }), deviation: 2, rate: 0.89 }],
  record: { dips: [{ from: -1, to: -0.35, cases: 1200, rate: 0.79, normalRate: 0.55 }], spikes: [{ from: 0.5, to: 20, cases: 900, rate: 0.89, normalRate: 0.57 }] },
};
const realmFlip: RealmFlip = { item: summary(100, "Rare pattern"), variantId: 7, realms: 40, buyRealmId: 2, buyPrice: 1000000, sellRealmId: 1, sellPrice: 2000000,
  competing: null, profit: 900000, roi: 0.9, itemLevel: null, pet: null };
let offline = false;
const requests: URL[] = [];

beforeEach(async () => {
  offline = false;
  requests.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname === "/api/realms") return Response.json([1, 2].map((id) => ({ connected_realm_id: id, realms: [{ id, name: `Realm ${id}`, slug: `realm-${id}` }] })));
    requests.push(url);
    if (offline) throw new Error("offline");
    return Response.json(url.pathname.endsWith("/realm-flips") ? [realmFlip] : commodities);
  }));
  await selectedRealm.retry(); selectedRealm.select(1);
  window.history.replaceState(null, "", "/flipping");
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replaceState(...args);
    // Next notifies useSearchParams after native history changes.
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const itemOrder = () => screen.getAllByRole("link").map((link) => link.textContent);

test("a failed load is not reported as an empty market and can be retried", async () => {
  offline = true;
  render(<FlippingClient />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Flips did not load.");
  expect(screen.queryByText(/Nothing sells/)).toBeNull();
  offline = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("link", { name: "Large dip" })).toBeVisible();
});

test("dips show the largest profit first, how such dips ended before, and can be resorted", async () => {
  render(<FlippingClient />);
  await screen.findByRole("link", { name: "Large dip" });
  expect(itemOrder()).toEqual(["Large dip", "Small dip"]);
  expect(screen.getByText("35% or more below")).toBeVisible();
  expect(screen.getByText("55%")).toBeVisible(); // the same outcome on ordinary days
  fireEvent.click(screen.getByRole("button", { name: "Total profit" }));
  expect(itemOrder()).toEqual(["Small dip", "Large dip"]);
});

test("the chosen view survives a revisit and item links lead back to it", async () => {
  const view = render(<FlippingClient />);
  fireEvent.click(await screen.findByRole("button", { name: "Sell high" }));
  const link = await screen.findByRole("link", { name: "Spiked ore" });
  expect(new URL(link.getAttribute("href")!, "https://copper.test").searchParams.get("from")).toBe("/flipping?view=spikes");
  view.unmount(); render(<FlippingClient />);
  expect(await screen.findByRole("link", { name: "Spiked ore" })).toBeVisible();
});

test("realm flips ask for the chosen direction and budget in copper and open the item across all realms", async () => {
  window.history.replaceState(null, "", "/flipping?view=realms");
  render(<FlippingClient />);
  const row = within((await screen.findByRole("link", { name: "Rare pattern" })).closest("tr")!);
  expect(requests.at(-1)!.searchParams.get("budget")).toBe("1000000000"); // 100,000 gold unless told otherwise
  expect(row.getByText(money("+90g"))).toBeVisible();
  expect(row.getByText("Realm 2")).toBeVisible();
  const url = new URL(row.getByRole("link", { name: "Rare pattern" }).getAttribute("href")!, "https://copper.test");
  expect(url.pathname).toBe("/items/100");
  // A realm in the link would replace the reader's own realm.
  expect(Object.fromEntries(url.searchParams)).toEqual({ from: "/flipping?view=realms", scope: "eu" });
  fireEvent.change(screen.getByRole("combobox", { name: "Buy price" }), { target: { value: "1000" } });
  fireEvent.click(screen.getByRole("button", { name: "Buy on Realm 1" }));
  await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toMatchObject({ connectedRealmId: "1", direction: "from", budget: "10000000" }));
  expect(window.location.search).toBe("?view=realms&budget=1000&direction=from");
});
