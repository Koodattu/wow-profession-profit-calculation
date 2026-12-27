import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CraftOpportunity } from "@/lib/api";
import { selectedRealm } from "@/lib/selected-realm";
import { summary } from "@/test/market-rows";
import BestCrafts from "./BestCrafts";

const craft = (recipeId: number, recipeName: string, values: Partial<CraftOpportunity>): CraftOpportunity => ({
  item: summary(recipeId, recipeName), recipeId, recipeName, professionId: 1, professionName: "Midnight Alchemy", outputQuantity: 1, reagentRank: 1, outputRank: 1, hasRanks: true,
  cost: 100_000, revenue: 200_000, netProfit: 90_000, margin: 0.9, usualProfit: 80_000, dependable: 80_000, soldPerDay: 100, potential: 450_000, ...values });

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => Response.json(new URL(input).pathname === "/api/realms"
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
