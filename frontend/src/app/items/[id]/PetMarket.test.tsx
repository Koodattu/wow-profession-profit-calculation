import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GearVariant, Item, ListedPet } from "@/lib/api";

const api = vi.hoisted(() => ({ variants: vi.fn(), pets: vi.fn(), query: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(api.query) }));
vi.mock("@/lib/selected-realm", () => ({ useSelectedRealm: () => ({ status: "ready", selectedId: 1, options: [{ id: 1, label: "Alpha", fullLabel: "Alpha" }] }) }));
vi.mock("@/lib/api", async (original) => ({ ...await original<object>(), fetchGearVariants: api.variants, fetchListedPets: api.pets,
  fetchGearListings: async () => ({ listings: [], total: 0, totalPages: 0, page: 1, observedAt: "", detailsAvailable: true }) }));
import PetMarket from "./PetMarket";

const item: Item = { id: 82800, name: "Pet Cage", itemQuality: 1, qualityRank: null, isReagent: false, isCraftedOutput: false, marketType: "realm", itemClass: "Miscellaneous", itemSubclass: "BattlePet", inventoryType: "NON_EQUIP" };
const pet = (name: string, price: number | null, listed: number): ListedPet => ({ name, icon: "pet", quality: 3, price, usual: 200, listed, realms: 4 });
const listing = (name: string): GearVariant => ({
  key: name, itemLevel: null, upgrade: null, stats: [], tags: [], sockets: 0, craftedStats: [], unknownBonusIds: [], detailsIncomplete: true,
  pet: { name, icon: "pet", level: 25, quality: 3 }, bonusLists: [], modifiers: [], context: null, wowhead: { url: "", tooltip: "" },
  realms: [{ connectedRealmId: 1, minBuyout: 100, totalQuantity: 1, numAuctions: 1, observedAt: "2026-12-27T00:00:00Z" }],
});
const view = () => render(<PetMarket item={item} back={{ href: "/items", label: "Market" }} />);
const names = () => within(screen.getByRole("table")).getAllByRole("link").map((link) => link.getAttribute("href")!.match(/pet=([^&]+)/)![1]);
beforeEach(() => {
  api.query = "";
  api.variants.mockReset().mockImplementation(async (_item: number, name: string) => ({ dataVersion: {}, variants: [listing(name)] }));
  api.pets.mockReset().mockResolvedValue({ pets: [pet("Golden Eye", 100, 3), pet("Overloaded Manaling", null, 9)] });
});
afterEach(cleanup);

test("a linked pet loads only its own listings, whatever the case of its name", async () => {
  api.query = "pet=golden+eye&scope=eu";
  view();
  expect(await screen.findByRole("button", { name: /View listings for Golden Eye, level 25/ })).toBeVisible();
  expect(api.variants).toHaveBeenLastCalledWith(82800, "Golden Eye");
  expect(screen.getByRole("heading", { name: "Golden Eye", level: 1 })).toBeVisible();
});

test("without a pet every pet on sale is listed, and can be searched and sorted", async () => {
  view();
  await screen.findByRole("table");
  expect(names()).toEqual(["Overloaded+Manaling", "Golden+Eye"]);
  fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
  expect(names()).toEqual(["Golden+Eye", "Overloaded+Manaling"]);
  fireEvent.change(screen.getByRole("searchbox", { name: "Find a pet" }), { target: { value: "mana over" } });
  expect(names()).toEqual(["Overloaded+Manaling"]);
  expect(api.variants).not.toHaveBeenCalled();
});

test("the pets can be loaded again after a failure", async () => {
  api.pets.mockRejectedValueOnce(new Error("offline"));
  view();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("table")).toBeVisible();
});
