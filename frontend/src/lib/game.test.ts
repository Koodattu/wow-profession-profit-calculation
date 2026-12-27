import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GAME", "forever");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const requested = () => String(vi.mocked(fetch).mock.lastCall?.[0]);

it("asks about the first auction house until another is picked, then remembers that one", async () => {
  const { fetchBestCrafts, fetchMarketOverview } = await import("./api");
  const { selectedRealm } = await import("./selected-realm");
  await selectedRealm.initialize();
  expect(selectedRealm.getSnapshot()).toMatchObject({ status: "ready", selectedId: 111 });
  await fetchMarketOverview();
  expect(requested()).toBe("/forever/api/market/overview?region=eu-111");

  selectedRealm.select(114);
  await fetchBestCrafts(114);
  expect(requested()).toBe("/forever/api/crafting/best?connectedRealmId=114&region=eu-114");

  vi.resetModules();
  const reopened = await import("./api");
  await reopened.fetchMarketOverview();
  expect(requested()).toBe("/forever/api/market/overview?region=eu-114");
});

it("names the region once when a request already has one", async () => {
  const { fetchRecipeCost } = await import("./api");
  await fetchRecipeCost(9952, "eu", 111);
  expect(requested()).toBe("/forever/api/crafting/recipes/9952?connectedRealmId=111&region=eu-111");
});

it("keeps its watchlist apart from retail's", async () => {
  localStorage.setItem("copper-watchlist-v1", JSON.stringify({ version: 1, items: [{ itemId: 2589, target: null }] }));
  const { watchlist } = await import("./watchlist");
  watchlist.initialize();
  expect(watchlist.getSnapshot()).toEqual({ ready: true, items: [] });
});
