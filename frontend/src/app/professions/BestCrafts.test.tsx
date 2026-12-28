import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CraftOpportunity } from "@/lib/api";
import { selectedRealm } from "@/lib/selected-realm";
import { craftingSkill } from "@/lib/concentration";
import { summary } from "@/test/market-rows";
import BestCrafts from "./BestCrafts";

const concentrated = (recipeId: number, recipeName: string, gain: number, points: number) => ({ ...craft(recipeId, recipeName, {}), gain, concentration: { difficulty: 400, costs: [{ skill: 0, points: points * 2 }, { skill: 0.8, points }, { skill: 0.9999, points }, { skill: 1, points: 0 }] } });
const craft = (recipeId: number, recipeName: string, values: Partial<CraftOpportunity>): CraftOpportunity => ({
  item: summary(recipeId, recipeName), recipeId, recipeName, professionId: 1, professionName: "Midnight Alchemy", outputQuantity: 1, reagentRank: 1, outputRank: 1, hasRanks: true,
  cost: 100_000, revenue: 200_000, netProfit: 90_000, margin: 0.9, usualProfit: 80_000, dependable: 80_000, soldPerDay: 100, potential: 450_000, ...values });

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); },
    () => window.location.search,
  )) };
});

beforeEach(async () => {
  localStorage.clear();
  window.history.replaceState(null, "", "/professions");
  vi.stubGlobal("fetch", vi.fn(async (input: string) => Response.json(new URL(input).pathname === "/api/crafting/concentration"
    ? [concentrated(3, "Big flask", 500_000, 250), concentrated(4, "Small gem", 300_000, 100)] : new URL(input).pathname === "/api/realms"
    ? [{ connected_realm_id: 1, realms: [{ id: 1, name: "Realm 1", slug: "realm-1" }] }]
    : [craft(1, "Steady seller", {}), craft(2, "Rare robe", { cost: 9_000_000, netProfit: 5_000_000, soldPerDay: null, potential: null })])));
  await selectedRealm.retry(); selectedRealm.select(1);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("starts with the server's ranking, sorts by profit and hides crafts over the material limit", async () => {
  render(<BestCrafts />);
  await screen.findByRole("link", { name: "Steady seller" });
  const order = () => screen.getAllByRole("link").map((link) => link.textContent);
  expect(order()).toEqual(["Steady seller", "Rare robe"]);
  fireEvent.click(screen.getByRole("button", { name: "Profit" }));
  expect(order()).toEqual(["Rare robe", "Steady seller"]);
  fireEvent.change(screen.getByRole("combobox", { name: "Materials" }), { target: { value: "100" } });
  expect(order()).toEqual(["Steady seller"]);
});

test("concentration is ranked by what each point adds, at the visitor's own skill where it is known", async () => {
  window.history.replaceState(null, "", "/professions?view=concentration");
  render(<BestCrafts />);
  await screen.findByRole("link", { name: "Small gem" });
  const order = () => screen.getAllByRole("link").map((link) => link.textContent);
  expect(order()).toEqual(["Small gem", "Big flask"]);
  expect(screen.getByRole("link", { name: "Small gem" }).closest("tr")).toHaveTextContent("+30s100–+30g");
  // Without any skill the gem takes 200 points, so the flask earns more with each.
  act(() => craftingSkill.set({ 4: 1 }));
  expect(order()).toEqual(["Big flask", "Small gem"]);
  // Enough skill makes concentration pointless.
  act(() => craftingSkill.set({ 4: 400 }));
  expect(order()).toEqual(["Big flask"]);
});
