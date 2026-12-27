import app from "./app";
import { env } from "./config/env";
import { game } from "./config/game";
import { startScheduler, runInitialSync } from "./jobs/scheduler";
import { initializeDatabase } from "./startup";
import { loadSavedGearData } from "./services/gear-data-sync";
import { getMarketAnalytics } from "./services/market-analytics";
import { ACTIVE_REGIONS } from "./config/regions";

// Migrations and the bundled catalog are required for the API to be usable.
await initializeDatabase();
await loadSavedGearData();

// The first visitor should not wait for months of history to be read.
for (const regionId of ACTIVE_REGIONS) void getMarketAnalytics(regionId);

// External price data can refresh in the background after startup.
startScheduler();
runInitialSync().catch((err) => console.error("[Startup] Initial sync error:", err));

console.log(`Copper backend (${game.id}) running on port ${env.BACKEND_PORT}`);

export default {
  port: env.BACKEND_PORT,
  fetch: app.fetch,
};
