import "./support/local-env";
import { afterAll, expect, spyOn, test } from "bun:test";
import app from "../src/app";
import { sql } from "../src/db";
import { blizzardClient } from "../src/services/blizzard";
import { recordTokenPrice } from "../src/services/wow-token";

const clean = () => sql`DELETE FROM token_prices WHERE region_id = 'eu'`;
afterAll(async () => { await clean(); await sql.end(); });

test("one token price is kept per hour, and old hours are averaged by day", async () => {
  await clean();
  const get = spyOn(blizzardClient, "get").mockResolvedValue({ price: 3_000_000_000 });
  await recordTokenPrice("eu");
  await recordTokenPrice("eu");
  get.mockRestore();
  await sql`INSERT INTO token_prices (region_id, observed_at, price) VALUES ('eu', '2026-01-05T08:00Z', 100), ('eu', '2026-01-05T20:00Z', 300)`;
  const history = await (await app.request("/api/market/token")).json() as { time: string; price: number }[];
  expect(history).toHaveLength(2);
  expect(history[0]).toEqual({ time: "2026-01-05T00:00:00.000Z", price: 200 });
  expect(history[1]!.price).toBe(3_000_000_000);
});
