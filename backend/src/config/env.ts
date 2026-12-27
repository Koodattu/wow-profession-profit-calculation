import { config } from "dotenv";
import { resolve } from "path";

// Load root .env first (Blizzard creds), then backend .env (overrides)
config({ path: resolve(import.meta.dir, "../../../.env") });
config({ path: resolve(import.meta.dir, "../../.env") });

function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function positiveInteger(key: string, fallback: number, min = 1): number {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(min === 1 ? `${key} must be a positive integer` : `${key} must be an integer of at least ${min}`);
  }
  return value;
}

/** Charts show hourly prices for 30 days, and weekly patterns need every weekday four times. */
const MIN_HOURLY_DAYS = 32;

export const env = {
  BLIZZARD_CLIENT_ID: required("BLIZZARD_CLIENT_ID"),
  BLIZZARD_CLIENT_SECRET: required("BLIZZARD_CLIENT_SECRET"),
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://wowtools:wowtools@localhost:5566/wowtools",
  BACKEND_PORT: positiveInteger("BACKEND_PORT", 4111),
  BLIZZARD_REQUEST_TIMEOUT_MS: positiveInteger("BLIZZARD_REQUEST_TIMEOUT_MS", 30_000),
  BLIZZARD_MAX_RETRIES: positiveInteger("BLIZZARD_MAX_RETRIES", 4),
  REALM_SYNC_CONCURRENCY: positiveInteger("REALM_SYNC_CONCURRENCY", 4),
  ITEM_METADATA_BATCH_SIZE: positiveInteger("ITEM_METADATA_BATCH_SIZE", 500),
  REALM_HISTORY_INTERVAL_HOURS: positiveInteger("REALM_HISTORY_INTERVAL_HOURS", 1),
  PRICE_STALE_AFTER_MINUTES: positiveInteger("PRICE_STALE_AFTER_MINUTES", 55),
  PRICE_READINESS_MAX_AGE_MINUTES: positiveInteger("PRICE_READINESS_MAX_AGE_MINUTES", 90),
  RAW_SNAPSHOT_RETENTION_DAYS: positiveInteger("RAW_SNAPSHOT_RETENTION_DAYS", 30),
  /** Days of hourly prices to keep in indexed history. Null keeps them all. */
  HOURLY_HISTORY_DAYS: process.env.HOURLY_HISTORY_DAYS ? positiveInteger("HOURLY_HISTORY_DAYS", MIN_HOURLY_DAYS, MIN_HOURLY_DAYS) : null,
  INDEXED_HISTORY: process.env.INDEXED_HISTORY === "true",
  HISTORY_ARCHIVE_DIR: process.env.HISTORY_ARCHIVE_DIR ?? resolve(import.meta.dir, "../../../backups/price-history"),
  NODE_ENV: process.env.NODE_ENV ?? "development",
} as const;
