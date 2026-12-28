import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { ItemInsights } from "@/lib/api";

const recipe = { recipeId: 5699, recipeName: "Wild Leather Cloak", professionName: "Leatherworking", outputItemId: 8215, itemQuality: 2, icon: null };
const insights: ItemInsights = { stats: null, reversion: null, vendorSell: null, vendorBuy: null, ranks: [], craftedBy: [recipe], usedIn: [{ ...recipe, recipeId: 7, recipeName: "Enchant Cloak", outputItemId: null }] };
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.resetModules(); });

async function tooltips(game: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GAME", game);
  const { default: ItemUses } = await import("./ItemUses");
  render(<ItemUses itemId={1} insights={insights} />);
  return ["Wild Leather Cloak", "Enchant Cloak"].map((name) => screen.getByRole("link", { name }).getAttribute("data-wowhead"));
}

test("a Forever recipe shows the item it makes, since its number means another spell on Wowhead", async () => {
  expect(await tooltips("forever")).toEqual(["item=8215&domain=forever", null]);
});

test("a retail recipe shows its spell", async () => {
  expect(await tooltips("")).toEqual(["spell=5699", "spell=7"]);
});
