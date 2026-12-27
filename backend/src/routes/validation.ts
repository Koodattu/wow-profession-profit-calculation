import type { Context } from "hono";
import { ACTIVE_REGIONS, DEFAULT_REGION } from "../config/regions";

/** The requested market, the default one when none is named, or null when it is not served here. */
export function requestRegion(c: Context): string | null {
  const region = c.req.query("region") || DEFAULT_REGION;
  return ACTIVE_REGIONS.includes(region) ? region : null;
}

/** IDs are stored in PostgreSQL integer columns. */
export function isDatabaseId(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
}
