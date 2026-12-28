import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GearVariant, Item } from "@/lib/api";

const api = vi.hoisted(() => ({ variants: vi.fn(), pets: vi.fn() }));
vi.mock("@/lib/selected-realm", () => ({ useSelectedRealm: () => ({ status: "ready", selectedId: 1, options: [{ id: 1, label: "Alpha", fullLabel: "Alpha" }] }) }));
vi.mock("@/lib/api", async (original) => ({ ...await original<object>(), fetchGearVariants: api.variants, fetchListedPets: api.pets,
  fetchGearListings: async () => ({ listings: [], total: 0, totalPages: 0, page: 1, observedAt: "", detailsAvailable: true }) }));
import PetMarket from "./PetMarket";

const item: Item = { id: 82800, name: "Pet Cage", itemQuality: 1, qualityRank: null, isReagent: false, isCraftedOutput: false, marketType: "realm", itemClass: "Miscellaneous", itemSubclass: "BattlePet", inventoryType: "NON_EQUIP" };
const listing = (name: string): GearVariant => ({
  key: name, itemLevel: null, upgrade: null, stats: [], tags: [], sockets: 0, craftedStats: [], unknownBonusIds: [], detailsIncomplete: true,
  pet: { name, icon: "pet", level: 25, quality: 3 }, bonusLists: [], modifiers: [], context: null, wowhead: { url: "", tooltip: "" },
  realms: [{ connectedRealmId: 1, minBuyout: 100, totalQuantity: 1, numAuctions: 1, observedAt: "2026-12-27T00:00:00Z" }],
});
beforeEach(() => {
  api.variants.mockReset().mockImplementation(async (_item: number, pet: string) => ({ dataVersion: {}, variants: [listing(pet)] }));
  api.pets.mockReset().mockResolvedValue({ pets: ["Golden Eye", "Overloaded Manaling"] });
});
afterEach(cleanup);

test("a linked pet loads only its own listings, and choosing another replaces them", async () => {
  render(<PetMarket item={item} initialScope="eu" initialPet="Golden Eye" />);
  expect(await screen.findByRole("button", { name: /View listings for Golden Eye, level 25/ })).toBeVisible();
  expect(api.variants.mock.calls).toEqual([[82800, "Golden Eye"]]);
  const search = screen.getByLabelText("Pet");
  fireEvent.change(search, { target: { value: "overl" } });
  expect(screen.getByText("Choose a pet to see its listings.")).toBeVisible();
  fireEvent.change(search, { target: { value: "overloaded manaling" } });
  expect(await screen.findByRole("button", { name: /View listings for Overloaded Manaling/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Golden Eye/ })).toBeNull();
  expect(api.variants).toHaveBeenLastCalledWith(82800, "Overloaded Manaling");
  expect(api.variants).toHaveBeenCalledTimes(2);
});

test("no listings load until a pet is chosen", async () => {
  const { container } = render(<PetMarket item={item} initialScope="realm" initialPet="" />);
  expect(screen.getByText("Choose a pet to see its listings.")).toBeVisible();
  await vi.waitFor(() => expect(container.querySelectorAll("datalist option")).toHaveLength(2));
  expect(api.variants).not.toHaveBeenCalled();
});

test("the pet names can be loaded again after a failure", async () => {
  api.pets.mockRejectedValueOnce(new Error("offline"));
  render(<PetMarket item={item} initialScope="realm" initialPet="" />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Choose a pet to see its listings.")).toBeVisible();
});
