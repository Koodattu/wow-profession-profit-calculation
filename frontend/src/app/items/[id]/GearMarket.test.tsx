import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GearListingsResponse, GearVariant, Item } from "@/lib/api";
import type { SelectedRealmState } from "@/lib/selected-realm";

const state = vi.hoisted(() => ({
  realm: { status: "ready", selectedId: 1, options: [{ id: 1, label: "Alpha (+1)", fullLabel: "Alpha / Beta" }, { id: 2, label: "Gamma", fullLabel: "Gamma" }] } as SelectedRealmState,
  variants: vi.fn(), listings: vi.fn(),
}));
vi.mock("@/lib/selected-realm", () => ({ useSelectedRealm: () => state.realm, selectedRealm: { select: (id: number) => { state.realm = { ...state.realm, status: "ready", selectedId: id }; } } }));
vi.mock("@/lib/api", async (original) => ({ ...await original<object>(), fetchGearVariants: state.variants, fetchGearListings: state.listings }));
import GearMarket from "./GearMarket";

const item: Item = { id: 271434, name: "Venom Rite Mantle", itemQuality: 4, qualityRank: null, isReagent: false, isCraftedOutput: false, marketType: "realm", itemClass: "Armor", itemSubclass: "Cloth", inventoryType: "Shoulder" };
const variant = (key: string, level: number, myth = false): GearVariant => ({
  key, itemLevel: level, upgrade: myth ? { group: 618, level: 1, max: 6, name: "Myth", fullName: "Myth 1/6" } : null,
  stats: [{ id: 40, name: "Versatility" }], tags: myth ? ["Mythic"] : [], sockets: 0, craftedStats: [40], unknownBonusIds: [], detailsIncomplete: false, pet: null,
  bonusLists: [12849], modifiers: [{ type: 29, value: 40 }], context: null,
  wowhead: { url: "https://www.wowhead.com/item=271434?bonus=12849&crafted-stats=40", tooltip: "item=271434&bonus=12849&crafted-stats=40" },
  realms: [1, 2].map((id) => ({ connectedRealmId: id, minBuyout: level * id, totalQuantity: 1, numAuctions: 1, observedAt: "2026-09-14T00:00:00Z" })),
});
/** One auction, told apart by its price in gold. */
const listings = (gold: number): GearListingsResponse => ({ listings: [{ id: String(gold), buyout: gold * 10_000, quantity: 1, bid: null, timeLeft: "LONG" }], total: 1, totalPages: 1, page: 1, observedAt: "2026-09-14T00:00:00Z", detailsAvailable: true });
beforeEach(() => { state.realm = { ...state.realm, status: "ready", selectedId: 1 }; state.variants.mockReset(); state.listings.mockReset().mockResolvedValue(listings(1)); });
afterEach(cleanup);

test("filters the same versions across the realm comparison and listings, retaining Wowhead identity", async () => {
  state.variants.mockResolvedValue({ dataVersion: { wowBuild: "12.1.0.69814" }, variants: [variant("myth", 318, true), variant("other", 282)] });
  state.listings.mockResolvedValue(listings(91));
  render(<GearMarket item={item} />);
  fireEvent.change(await screen.findByLabelText("Upgrade track"), { target: { value: "618" } });
  expect(screen.queryByRole("button", { name: /View listings for ilvl 282/ })).toBeNull();
  expect(screen.getByRole("heading", { name: "1 version on Alpha (+1)" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /View listings for ilvl 318/ }));
  expect(await screen.findByRole("row", { name: /^91g/ })).toBeVisible();
  expect(screen.getByRole("link", { name: "This version on Wowhead" }).getAttribute("data-wowhead")).toContain("bonus=12849&crafted-stats=40");
  expect(state.listings).toHaveBeenCalledWith(271434, 1, "myth", 1);
  const realmButton = screen.getByRole("button", { name: /Alpha/, pressed: true });
  expect(realmButton.getAttribute("title")).toBe("Alpha / Beta");
});

test("a late response from the previous realm cannot replace the selected realm's listings", async () => {
  state.variants.mockResolvedValue({ dataVersion: { wowBuild: "12.1.0.69814" }, variants: [variant("single", 318)] });
  let finishFirst!: (value: GearListingsResponse) => void;
  state.listings.mockImplementation((_item: number, realm: number) => realm === 1 ? new Promise<GearListingsResponse>((resolve) => { finishFirst = resolve; }) : Promise.resolve(listings(22)));
  render(<GearMarket item={item} />);
  await waitFor(() => expect(state.listings).toHaveBeenCalledWith(271434, 1, "single", 1));
  fireEvent.change(screen.getByLabelText("Realm"), { target: { value: "2" } });
  await screen.findByRole("row", { name: /^22g/ });
  await act(async () => finishFirst(listings(11)));
  expect(screen.queryByRole("row", { name: /^11g/ })).toBeNull();
  expect(within(screen.getByRole("table", { name: "Buyout listings" })).getByRole("row", { name: /^22g/ })).toBeTruthy();
  expect(state.realm.selectedId).toBe(1);
});

test("a single untracked version has no irrelevant filters and its listings are open from the start", async () => {
  state.variants.mockResolvedValue({ dataVersion: { wowBuild: "12.1.0.69814" }, variants: [variant("single", 5)] });
  state.listings.mockResolvedValue(listings(7));
  render(<GearMarket item={item} />);
  await screen.findByRole("row", { name: /^7g/ });
  const version = screen.getByRole("button", { name: /View listings for ilvl 5/, expanded: true });
  fireEvent.click(version);
  expect(screen.queryByRole("row", { name: /^7g/ })).toBeNull();
  expect(version).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByLabelText("Upgrade track")).toBeNull();
  expect(screen.queryByLabelText("Item level")).toBeNull();
});

test("sorts by cheapest buyout by default and switches scope without changing the saved realm", async () => {
  const expensive = variant("expensive", 328, true);
  const cheap = variant("cheap", 279);
  cheap.realms[1].minBuyout = 100;
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [expensive, cheap] });
  render(<GearMarket item={item} />);
  await screen.findByRole("button", { name: /View listings for ilvl 279/ });
  expect(screen.getAllByRole("button", { name: /View listings for/ })[0]).toHaveAccessibleName(/ilvl 279/);
  fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "level" } });
  expect(screen.getAllByRole("button", { name: /View listings for/ })[0]).toHaveAccessibleName(/ilvl 328/);
  fireEvent.click(screen.getByRole("button", { name: "All EU realms" }));
  state.listings.mockResolvedValue(listings(33));
  fireEvent.click(screen.getByRole("button", { name: /View listings for ilvl 279/ }));
  await screen.findByRole("row", { name: /^33g/ });
  expect(state.listings).toHaveBeenCalledWith(item.id, 2, "cheap", 1);
  expect(state.realm.selectedId).toBe(1);
});

test("combines both stat filters and can recover from an empty result", async () => {
  const myth = variant("myth", 318, true);
  myth.stats.push({ id: 32, name: "Critical Strike" });
  const other = variant("other", 282);
  other.stats = [{ id: 36, name: "Haste" }, { id: 5, name: "Intellect" }];
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [myth, other] });
  render(<GearMarket item={item} />);
  fireEvent.change(await screen.findByLabelText("Stat"), { target: { value: "40" } });
  fireEvent.change(screen.getByLabelText("Additional stat"), { target: { value: "32" } });
  expect(screen.getAllByRole("button", { name: /View listings for/ })).toHaveLength(1);
  expect(screen.queryByRole("option", { name: "Intellect" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Item level"), { target: { value: "282" } });
  expect(screen.getByRole("heading", { name: /No matching offers/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  expect(screen.getAllByRole("button", { name: /View listings for/ })).toHaveLength(2);
});

test("lists every version at once, and starts from the top on another realm", async () => {
  const variants = Array.from({ length: 40 }, (_, index) => variant(`v${index}`, 280 + index));
  state.variants.mockResolvedValue({ dataVersion: {}, variants });
  const view = render(<GearMarket item={item} />);
  await screen.findByRole("button", { name: /View listings for ilvl 280/ });
  expect(screen.getAllByRole("button", { name: /View listings for/ })).toHaveLength(40);
  screen.getByRole("region", { name: "Versions" }).scrollTop = 500;
  state.realm = { ...state.realm, status: "ready", selectedId: 2 };
  view.rerender(<GearMarket item={item} />);
  expect(screen.getAllByRole("button", { name: /View listings for/ })).toHaveLength(40);
  expect(screen.getByRole("region", { name: "Versions" }).scrollTop).toBe(0);
});

test("loads more auctions when the end of the list is scrolled into view, and can retry a part that failed", async () => {
  let reachEnd = () => {};
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { reachEnd = () => callback([{ isIntersecting: true }]); }
    observe() {}
    disconnect() {}
  });
  const part = (page: number, ...ids: number[]) => ({ ...listings(1), listings: ids.map((id) => ({ ...listings(id).listings[0] })), total: 3, page, totalPages: 2 });
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [variant("many", 318)] });
  state.listings.mockResolvedValueOnce(part(1, 1, 2)).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(part(2, 2, 3));
  render(<GearMarket item={item} />);
  await screen.findByRole("row", { name: /^2g/ });
  expect(state.listings).toHaveBeenCalledTimes(1);
  act(() => reachEnd());
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByRole("row", { name: /^3g/ });
  expect(state.listings).toHaveBeenLastCalledWith(item.id, 1, "many", 2);
  expect(within(screen.getByRole("table", { name: "Buyout listings" })).getAllByRole("row").slice(1).map((row) => row.textContent)).toEqual(["1g2 to 12 h", "2g2 to 12 h", "3g2 to 12 h"]);
  expect(screen.queryByText("Loading more listings…")).toBeNull();
  vi.unstubAllGlobals();
});

test("a level shared by every version is said once instead of in each row", async () => {
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [variant("a", 63), { ...variant("b", 63), stats: [{ id: 36, name: "Haste" }] }] });
  const view = render(<GearMarket item={item} />);
  expect(await screen.findByText("Item level 63")).toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "ilvl" })).toBeNull();
  view.unmount();
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [variant("a", 63), variant("b", 70)] });
  render(<GearMarket item={item} />);
  expect(await screen.findByRole("columnheader", { name: "ilvl" })).toBeVisible();
  expect(screen.queryByText(/^Item level \d/)).toBeNull();
});

test("shows an actionable other-realm empty state and falls back to EU without a saved realm", async () => {
  const elsewhere = variant("elsewhere", 318);
  elsewhere.realms = elsewhere.realms.filter((realm) => realm.connectedRealmId === 2);
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [elsewhere] });
  const view = render(<GearMarket item={item} />);
  fireEvent.click(await screen.findByRole("button", { name: "Search all EU realms" }));
  expect(screen.getByRole("button", { name: /View listings for ilvl 318/ })).toBeTruthy();
  state.realm = { ...state.realm, status: "selection-required", selectedId: null };
  view.rerender(<GearMarket item={item} />);
  expect(screen.getByRole("button", { name: "All EU realms" })).toHaveAttribute("aria-pressed", "true");
});

test("one version is open at a time, under its own row", async () => {
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [variant("a", 282), variant("b", 318, true)] });
  state.listings.mockImplementation(async (_item: number, _realm: number, key: string) => listings(key === "a" ? 41 : 42));
  render(<GearMarket item={item} />);
  await screen.findByRole("button", { name: /ilvl 282/ });
  const [first, second] = [screen.getByRole("button", { name: /ilvl 282/ }), screen.getByRole("button", { name: /ilvl 318/ })];
  expect(state.listings).not.toHaveBeenCalled();
  fireEvent.click(first);
  expect(first.closest("tr")!.nextElementSibling).toContainElement(await screen.findByRole("row", { name: /^41g/ }));
  fireEvent.click(second);
  expect(second.closest("tr")!.nextElementSibling).toContainElement(await screen.findByRole("row", { name: /^42g/ }));
  expect(screen.queryByRole("row", { name: /^41g/ })).toBeNull();
  expect(first).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("retries a failed listing request, and a stack shows its quantity and the price of one", async () => {
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [variant("stack", 5)] });
  const stack = listings(6);
  stack.listings[0].quantity = 3;
  state.listings.mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(stack);
  render(<GearMarket item={item} />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  const row = await screen.findByRole("row", { name: /^6g/ });
  expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["6g", "3", "2g", "2 to 12 h"]);
});

test("an item without levels or upgrades is listed by name instead of missing gear details", async () => {
  state.variants.mockResolvedValue({ dataVersion: {}, variants: [{ ...variant("only", 0), itemLevel: null, stats: [], detailsIncomplete: true }] });
  render(<GearMarket item={{ ...item, name: "Rare pattern", itemClass: "Recipe", itemSubclass: "Tailoring", inventoryType: "NON_EQUIP" }} />);
  expect(await screen.findByRole("button", { name: /View listings for Rare pattern/ })).toBeVisible();
  expect(screen.queryByText(/unavailable/)).toBeNull();
});
