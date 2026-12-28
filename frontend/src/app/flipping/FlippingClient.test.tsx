import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CommodityFlips, DipRow, FlipChoices, GearFlip, GearFlips as GearFlipsData, PriceMove, PriceMoves, RealmFlip, TimeFlipRow } from "@/lib/api";
import { selectedRealm } from "@/lib/selected-realm";
import { money } from "@/test/money";
import { stats, summary } from "@/test/market-rows";
import FlippingClient from "./FlippingClient";
import GearFlips from "./GearFlips";

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); },
    () => window.location.search,
  )) };
});

const dip = (id: number, name: string, profit: number): DipRow => ({ item: summary(id, name), stats: stats(id), buyPrice: 10000, sellPrice: 20000, units: 10, profitPerUnit: 9000, roi: 0.9, profit, rate: 0.79 });
const choices: FlipChoices = { categories: [{ value: "Tradeskill", count: 5 }, { value: "unknown", count: 1 }], subcategories: [{ value: "Herb", count: 2 }, { value: "Cloth", count: 3 }],
  slots: [], rarities: [{ value: "1", count: 4 }, { value: "3", count: 2 }] };
const commodities: CommodityFlips = { days: 120,
  dips: { rows: [dip(1, "Small dip", 10000), dip(2, "Large dip", 90000)], choices },
  spikes: { rows: [{ item: summary(3, "Spiked ore"), stats: stats(3, { price: 30000 }), deviation: 2, rate: 0.89 }], choices },
  record: { dips: [{ from: -1, to: -0.35, cases: 1200, rate: 0.79, normalRate: 0.55 }], spikes: [{ from: 0.5, to: 20, cases: 900, rate: 0.89, normalRate: 0.57 }] },
};
const realmFlip: RealmFlip = { item: summary(100, "Rare pattern"), variantId: 7, realms: 40, buyRealmId: 2, buyPrice: 1000000, sellRealmId: 1, sellPrice: 2000000,
  competing: null, profit: 900000, roi: 0.9, itemLevel: null, pet: null };
const timeFlip = (id: number, name: string, values: Partial<TimeFlipRow> = {}): TimeFlipRow => ({ item: summary(id, name), stats: stats(id), buyHour: 5, sellHour: 20, buyPrice: 8000, sellPrice: 12000,
  profitPerUnit: 3400, units: 5, profit: 17000, roi: 0.42, chance: 0.66, profile: Array.from({ length: 24 }, (_, hour) => (hour === 5 ? -0.2 : hour === 20 ? 0.2 : 0)), ...values });
let timeFlips = { days: 14, flips: [timeFlip(5, "Morning herb"), timeFlip(6, "Night ore", { buyHour: 23, sellHour: 8, profit: 90000 })] };
const move = (id: number, name: string, values: Partial<PriceMove> = {}): PriceMove => ({ item: summary(id, name), stats: stats(id), buyPrice: 10000, sellPrice: 16000, sellAt: "2026-12-31T19:00:00.000Z",
  profitPerUnit: 5200, units: 10, profit: 52000, roi: 0.52, chance: 0.61, path: Array.from({ length: 29 }, (_, step) => step * 0.02), ...values });
/** Cheap on Tuesday evening, dear on Thursday from 09:00. */
const week = Array.from({ length: 56 }, (_, slot) => (slot === 15 ? -0.04 : slot === 27 ? 0.08 : 0));
let priceMoves: PriceMoves = { days: 35, choices, week, moves: [move(8, "Cheap flask", { chance: null }), move(9, "Falling gem", { profit: 90000 })] };
const gearFlip = (suffix: string, sellRate: number, profit: number): GearFlip => ({ item: summary(7, "Eternal Gloves"), suffix, buyPrice: 5000, sellPrice: 20000, worth: 25000, factor: 8.36, competing: 1, profit, roi: 2.8,
  sellRate, own: 1, similar: 140 });
let gearFlips: GearFlipsData = { choices: null, levels: [[1, 99], [50, 59]], days: 5, flips: [gearFlip("of the Bear", 0.75, 14000), gearFlip("of Healing", 0.3, 20000)],
  endings: [{ suffix: "of Spirit", levels: [{ factor: 0.62, sellRate: 0.3, sold: 40, price: 5000 }, null] },
    { suffix: "of Arcane Resistance", levels: [{ factor: 2.1, sellRate: 0.55, sold: 6, price: 160000 }, null] }, // too few to rank
    { suffix: "of the Bear", levels: [{ factor: 1.5, sellRate: 0.6, sold: 1250, price: 20000 }, { factor: 2, sellRate: 0.4, sold: 90, price: 60000 }] }] };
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
    return Response.json(url.pathname.endsWith("/realm-flips") ? { rows: [realmFlip], choices } : url.pathname.endsWith("/time-flips") ? timeFlips : url.pathname.endsWith("/price-moves") ? priceMoves : url.pathname.endsWith("/gear-flips") ? gearFlips : commodities);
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

test("the week ahead says when to sell, and the time to sell can be limited", async () => {
  window.history.replaceState(null, "", "/flipping?view=time");
  render(<FlippingClient />);
  const row = within((await screen.findByRole("link", { name: "Falling gem" })).closest("tr")!);
  expect(row.getByText("Thu 20:00")).toBeVisible(); // server time, an hour ahead of UTC
  expect(row.getByText("61%")).toBeVisible();
  expect(itemOrder()).toEqual(["Cheap flask", "Falling gem"]); // the server's order
  expect(screen.getByText("Tue 21:00")).toBeVisible();
  expect(screen.getByText("Thu 09:00")).toBeVisible();
  fireEvent.change(screen.getByRole("combobox", { name: "When to sell" }), { target: { value: "weekend" } });
  await waitFor(() => expect(requests.at(-1)!.searchParams.get("sell")).toBe("weekend"));
  expect(window.location.search).toBe("?view=time&sell=weekend");
  fireEvent.click(screen.getByRole("button", { name: "Buy low" }));
  expect(window.location.search).toBe("");
});

test("a forecast waits for three weeks of prices", async () => {
  priceMoves = { days: 3, moves: [], choices: null, week: null };
  window.history.replaceState(null, "", "/flipping?view=time");
  render(<FlippingClient />);
  expect(await screen.findByText("Only 3 days of prices so far. This needs about three weeks.")).toBeVisible();
});

test("time-of-day flips say when to buy and sell and how likely that is to work", async () => {
  window.history.replaceState(null, "", "/flipping?view=time&sell=daily");
  render(<FlippingClient />);
  const day = within((await screen.findByRole("link", { name: "Morning herb" })).closest("tr")!);
  expect(day.getByText("05:00")).toBeVisible();
  expect(day.getByText("20:00")).toBeVisible();
  expect(day.queryByText("next day")).toBeNull();
  expect(day.getByText("66%")).toBeVisible();
  expect(day.getByRole("img", { name: "20% below the day's average at 05:00, 20% above at 20:00" })).toBeVisible();
  expect(within(screen.getByRole("link", { name: "Night ore" }).closest("tr")!).getByText("next day")).toBeVisible();
  expect(itemOrder()).toEqual(["Night ore", "Morning herb"]);
});

test("a week without enough prices is not reported as a market without flips", async () => {
  timeFlips = { days: 3, flips: [] };
  window.history.replaceState(null, "", "/flipping?view=time&sell=daily");
  render(<FlippingClient />);
  expect(await screen.findByText(/Only 3 days of prices so far/)).toBeVisible();
});

test("gear flips name the whole version, keep the server's order and compare endings", async () => {
  const view = render(<GearFlips head={null} from="" />);
  const row = within((await screen.findByRole("link", { name: "Eternal Gloves of the Bear" })).closest("tr")!);
  expect(row.getByText("75%")).toBeVisible();
  expect(row.getByText("8.4×")).toBeVisible();
  expect(row.getByText("140")).toBeVisible();
  expect(itemOrder()).toEqual(["Eternal Gloves of the Bear", "Eternal Gloves of Healing"]);
  fireEvent.click(screen.getByRole("button", { name: "Profit" }));
  expect(itemOrder()).toEqual(["Eternal Gloves of Healing", "Eternal Gloves of the Bear"]);
  const endings = () => within(screen.getByRole("region", { name: "What endings are worth" })).getAllByRole("row").slice(1).map((line) => within(line).getAllByRole("cell").map((cell) => cell.textContent));
  expect(endings().map(([ending, factor, , sellRate, sold]) => [ending, factor, sellRate, sold])).toEqual([["of the Bear", "1.5×", "60%", "1,250"], ["of Spirit", "0.6×", "30%", "40"]]);
  fireEvent.change(screen.getByRole("combobox", { name: "Item level" }), { target: { value: "1" } });
  expect(endings().map(([ending, factor]) => [ending, factor])).toEqual([["of the Bear", "2.0×"]]);
  view.unmount();
  gearFlips = { days: 1, flips: [], choices: null, endings: [], levels: [] };
  render(<GearFlips head={null} from="" />);
  expect(await screen.findByText(/need two full days of counted sales/)).toBeVisible();
});

test("flips can be narrowed to a kind of item the list holds, and the filters leave with the view", async () => {
  render(<FlippingClient />);
  await screen.findByRole("link", { name: "Large dip" });
  const options = (name: string) => within(screen.getByRole("combobox", { name })).getAllByRole("option").map((option) => option.textContent);
  expect(options("Type")).toEqual(["All types", "Tradeskill (5)", "Unknown (1)"]);
  expect(options("Rarity")).toEqual(["Any rarity", "Common (4)", "Rare (2)"]);
  expect(screen.queryByRole("combobox", { name: "Slot" })).toBeNull(); // commodities are not worn
  fireEvent.change(screen.getByRole("combobox", { name: "Type" }), { target: { value: "Tradeskill" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Subtype" }), { target: { value: "Herb" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Rarity" }), { target: { value: "3" } });
  await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ category: "Tradeskill", subcategory: "Herb", rarity: "3" }));
  // A subtype belongs to its type.
  fireEvent.change(screen.getByRole("combobox", { name: "Type" }), { target: { value: "unknown" } });
  await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ category: "unknown", rarity: "3" }));
  fireEvent.click(screen.getByRole("button", { name: "By time" }));
  expect(window.location.search).toBe("?view=time");
});

test("filters that leave nothing can be cleared", async () => {
  timeFlips = { days: 14, flips: [] };
  window.history.replaceState(null, "", "/flipping?view=time&sell=daily&category=Tradeskill&budget=1000");
  render(<FlippingClient />);
  expect(await screen.findByText("Nothing matches these filters.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(window.location.search).toBe("?view=time&sell=daily");
  expect(await screen.findByText(/Nothing changes price through the day/)).toBeVisible();
});
