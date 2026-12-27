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
  watchlist.setTarget(9, 250);
  watchlist.toggle(5);
  expect(JSON.parse(localStorage.getItem("copper-watchlist-v1")!).items).toEqual([{ itemId: 9, target: 250 }]);
});

test("a target is reached at or below its price, never without a listing", () => {
  expect(reachedTarget({ itemId: 1, target: 100 }, 100)).toBe(true);
  expect(reachedTarget({ itemId: 1, target: 100 }, 101)).toBe(false);
  expect(reachedTarget({ itemId: 1, target: 100 }, null)).toBe(false);
  expect(reachedTarget({ itemId: 1, target: null }, 1)).toBe(false);
});
