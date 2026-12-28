import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(() => { localStorage.clear(); vi.resetModules(); });
afterEach(() => vi.unstubAllEnvs());

/** Opens a page with what the browser has saved, and reports where the visitor ends up. */
async function open(path: string, { game, referrer = "" }: { game?: "forever"; referrer?: string } = {}) {
  if (game) vi.stubEnv("NEXT_PUBLIC_GAME", game);
  const { START_SCRIPT } = await import("./start-script");
  const replace = vi.fn();
  const setAttribute = vi.fn();
  new Function("localStorage", "location", "document", START_SCRIPT)(localStorage, { pathname: path, origin: "https://copper.test", replace }, { referrer, documentElement: { setAttribute } });
  return { opened: replace.mock.lastCall?.[0] ?? path, asked: setAttribute.mock.calls.some(([name]) => name === "data-first-visit") };
}

test("a new visitor is asked on either front page, but not on a linked page", async () => {
  expect(await open("/")).toEqual({ opened: "/", asked: true });
  expect(await open("/items/2589")).toEqual({ opened: "/items/2589", asked: false });
  vi.resetModules();
  expect(await open("/forever", { game: "forever" })).toEqual({ opened: "/forever", asked: true });
});

test.each([["copper-game-v1", "retail"], ["wow-selected-connected-realm", "1084"], ["copper-forever-house-v1", "113"]])("someone with %s saved is not asked", async (key, value) => {
  localStorage.setItem(key, value);
  expect(await open("/")).toEqual({ opened: "/", asked: false });
});

test("the front page opens the saved game, unless its visitor just came from it", async () => {
  localStorage.setItem("copper-game-v1", "forever");
  expect((await open("/")).opened).toBe("/forever");
  expect((await open("/", { referrer: "https://copper.test.example/" })).opened).toBe("/forever");
  expect((await open("/", { referrer: "https://copper.test/forever/items" })).opened).toBe("/");
  expect((await open("/items")).opened).toBe("/items");
});
