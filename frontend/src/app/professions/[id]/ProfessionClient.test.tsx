import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { money } from "@/test/money";
import { selectedRealm } from "@/lib/selected-realm";
import type { ProfessionDetail, RankScenario } from "@/lib/api";
import ProfessionClient from "./ProfessionClient";

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); },
    () => window.location.search,
  )) };
});

const profession: ProfessionDetail = { id: 1, name: "Alchemy", expansion: "Midnight",
  categories: [{ id: 10, name: "Potions", professionId: 1, topCategoryId: null, topCategoryName: null }] };
/** Sort buttons repeat in every scenario, in the order of the ways to craft. */
const sortBy = (label: string, scenarioIndex: number) => fireEvent.click(screen.getAllByRole("button", { name: label })[scenarioIndex]);
function scenario(key: string, profit: number | null): RankScenario {
  return { scenarioKey: key, reagentRank: 1, outputRank: 1, cost: { totalCost: 10000, reagents: [] },
    outputItemId: key.endsWith(":2") ? 21 : 20, outputItemName: "Potion", outputItemQuality: 1, outputQuantity: 5,
    outputUnitPrice: null, outputTotalPrice: profit === null ? null : profit + 10000, profit };
}

beforeEach(async () => {
  window.history.replaceState(null, "", "/professions/1");
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => { replaceState(...args); window.dispatchEvent(new PopStateEvent("popstate")); });
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname === "/api/realms") return Response.json([{ connected_realm_id: 1, realms: [{ id: 1, name: "Test", slug: "test" }] }]);
    return Response.json([
      { recipeId: 101, recipeName: "Alpha potion", categoryId: 10, scenarios: [scenario("rank:1:1", 20000), scenario("rank:2:2", -10000), scenario("rank:1:2", 30000)] },
      { recipeId: 102, recipeName: "Beta potion", categoryId: 10, scenarios: [scenario("rank:1:1", 50000), scenario("rank:2:2", 60000)] },
      { recipeId: 105, recipeName: "Losing potion", categoryId: 10, scenarios: [scenario("rank:1:1", -5000), scenario("rank:2:2", -6000)] },
      { recipeId: 103, recipeName: "Missing potion", categoryId: 10, scenarios: [scenario("rank:1:1", null), scenario("rank:2:2", null)] },
    ]);
  }));
  await selectedRealm.retry(); selectedRealm.select(1);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test.each(["", "?compare=0&scenario=rank%3A2%3A2", "?compare=1"])("shows all scenario prices side by side on entry %s", async (search) => {
  window.history.replaceState(null, "", `/professions/1${search}`);
  render(<ProfessionClient profession={profession} />);
  const recipe = await screen.findByRole("link", { name: "Alpha potion" });
  const table = screen.getByRole("table");
  for (const name of ["Rank 1 materials", "Rank 2 materials", "Rank 1 materials, concentration"]) {
    expect(within(table).getByRole("columnheader", { name })).toBeVisible();
  }
  const row = recipe.closest("tr")!;
  expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "1g", "3g", "+1g 85s", "185%", "1g", "0c", "−1g", "−100%", "1g", "4g", "+2g 80s", "280%",
  ]);
  expect(screen.queryByRole("combobox", { name: "Scenario" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Compare all scenarios" })).not.toBeInTheDocument();
  const missingRow = screen.getByRole("link", { name: "Missing potion" }).closest("tr")!;
  expect(within(missingRow).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "1g", "–", "–", "–", "1g", "–", "–", "–", "–", "–", "–", "–",
  ]);
});

test("an item without ranks shows its one price once", async () => {
  const gear = (key: string) => ({ ...scenario(key, 20000), outputItemId: 20 });
  vi.mocked(fetch).mockResolvedValueOnce(Response.json([
    { recipeId: 101, recipeName: "Bronze sword", categoryId: 10, qualityTierType: "simple", scenarios: ["rank:1:1", "rank:2:2", "rank:1:2"].map(gear) },
  ]));
  render(<ProfessionClient profession={profession} />);
  const row = (await screen.findByRole("link", { name: "Bronze sword" })).closest("tr")!;
  expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["1g", "3g", "+1g 85s", "185%", "One price for every quality"]);
});

test("a demand column shows up once any recipe has a value for it", async () => {
  const market = { typical: 20000, change7d: null, movedPerDay: 12, spark: [] };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json([
    { recipeId: 101, recipeName: "Alpha potion", categoryId: 10, scenarios: [{ ...scenario("rank:1:1", 20000), outputMarket: market }] },
    { recipeId: 102, recipeName: "Beta potion", categoryId: 10, scenarios: [scenario("rank:1:1", 50000)] },
  ]));
  render(<ProfessionClient profession={profession} />);
  const demand = (name: string) => within(screen.getByRole("link", { name }).closest("tr")!).getAllByRole("cell").slice(-2).map((cell) => cell.textContent);
  await screen.findByRole("link", { name: "Alpha potion" });
  expect(demand("Alpha potion")).toEqual(["10g", "12"]);
  expect(demand("Beta potion")).toEqual(["–", "–"]);
  expect(screen.queryByRole("columnheader", { name: "Week" })).toBeNull();
});

test("search, selected-scenario ranking and positive filtering keep unknown prices out and survive revisit", async () => {
  const view = render(<ProfessionClient profession={profession} />);
  await screen.findByRole("link", { name: "Alpha potion" });
  fireEvent.change(screen.getByRole("textbox", { name: "Search recipes" }), { target: { value: "potions" } });
  expect(screen.getByRole("link", { name: "Alpha potion" })).toBeVisible(); // category search
  sortBy("Profit", 0);
  await waitFor(() => expect(screen.getAllByRole("link").filter((link) => /potion$/.test(link.textContent ?? "")).map((link) => link.textContent)).toEqual(["Beta potion", "Alpha potion", "Losing potion", "Missing potion"]));
  sortBy("Profit", 1);
  fireEvent.click(screen.getByRole("checkbox", { name: "Only profitable" }));
  expect(screen.getByRole("link", { name: "Alpha potion" })).toBeVisible(); // loses here, but earns in another scenario
  expect(screen.queryByRole("link", { name: "Losing potion" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Missing potion" })).toBeNull();
  const link = screen.getByRole("link", { name: "Beta potion" });
  expect(within(link.closest("tr")!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "1g", "6g", "+4g 70s", "470%", "1g", "7g", "+5g 65s", "565%", "–", "–", "–", "–",
  ]);
  expect(screen.getByRole("columnheader", { name: "Rank 1 materials, concentration" })).toBeVisible();
  expect(new URL(link.getAttribute("href")!, window.location.origin).searchParams.get("from")).toBe(`/professions/1${window.location.search}`);
  view.unmount(); render(<ProfessionClient profession={profession} />);
  await screen.findByRole("link", { name: "Beta potion" });
  expect(screen.getByRole("textbox", { name: "Search recipes" })).toHaveValue("potions");
  expect(screen.getAllByRole("columnheader", { name: "Profit" }).map((header) => header.getAttribute("aria-sort"))).toEqual([null, "descending", null]);
  fireEvent.change(screen.getByRole("textbox", { name: "Search recipes" }), { target: { value: "unmatched" } });
  expect(screen.getByText("No recipes match these filters.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  await screen.findByRole("link", { name: "Alpha potion" });
});

test("keeps every salvage input visible when changing the sorting scenario", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json([
    { recipeId: 104, recipeName: "Salvage materials", categoryId: 10, scenarios: [
      { ...scenario("salvage:21", 20000), isSalvage: true, inputItemId: 21 },
      { ...scenario("salvage:22", -10000), isSalvage: true, inputItemId: 22 },
      { ...scenario("salvage:23", null), isSalvage: true, inputItemId: 23 },
    ] },
  ]));
  render(<ProfessionClient profession={profession} />);
  const recipe = await screen.findByRole("link", { name: "Salvage materials" });
  sortBy("Profit", 2);
  const row = within(recipe.closest("tr")!);
  expect(row.getByText("Profit by input")).toBeVisible();
  for (const [label, price] of [["Input 21", "+1g 85s"], ["Input 22", "−1g"], ["Input 23", "–"]]) {
    const input = row.getByText(label);
    expect(input).toBeVisible();
    expect(within(input.parentElement!).getByText(price === "–" ? price : money(price))).toBeVisible();
  }
});
