import { beforeEach, expect, test } from "vitest";
import { reachedTarget, watchlist } from "./watchlist";

beforeEach(() => {
  localStorage.setItem("copper-watchlist-v1", JSON.stringify({ version: 1, items: [{ itemId: 5, target: 100 }, { itemId: 5, target: 100 }, { itemId: -1, target: null }, { itemId: 7, target: "cheap" }] }));
  watchlist.initialize();
  window.dispatchEvent(new StorageEvent("storage", { key: "copper-watchlist-v1" }));
});

test("damaged and repeated entries are ignored, valid ones survive", () => {
  expect(watchlist.getSnapshot().items).toEqual([{ itemId: 5, target: 100 }]);
});

test("watching, setting a target and unwatching are stored", () => {
  watchlist.toggle(9);
  watchlist.setPrices("9", { target: 250 });
  watchlist.setPrices("9", { sellAt: 400 });
  watchlist.toggle(5);
  expect(JSON.parse(localStorage.getItem("copper-watchlist-v1")!).items).toEqual([{ itemId: 9, target: 250, sellAt: 400 }]);
});

test("pets are watched one by one, though all of them are the same item", () => {
  watchlist.toggle(82800, "Worg Pup");
  watchlist.toggle(82800, "Golden Eye");
  watchlist.toggle(82800, "Worg Pup");
  expect(watchlist.getSnapshot().items.slice(1)).toEqual([{ itemId: 82800, pet: "Golden Eye", target: null }]);
});

test("a target is reached at or below its price, never without a listing", () => {
  expect(reachedTarget({ itemId: 1, target: 100 }, 100)).toBe("buy");
  expect(reachedTarget({ itemId: 1, target: 100 }, 101)).toBeNull();
  expect(reachedTarget({ itemId: 1, target: 100 }, null)).toBeNull();
  expect(reachedTarget({ itemId: 1, target: null }, 1)).toBeNull();
  expect(reachedTarget({ itemId: 1, target: 100, sellAt: 300 }, 300)).toBe("sell");
  expect(reachedTarget({ itemId: 1, target: 100, sellAt: 300 }, 299)).toBeNull();
});
