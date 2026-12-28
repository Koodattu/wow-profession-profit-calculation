# Copper — EU Auction House

A fast, compact EU Retail auction-house tracker with profession cost calculations as one focused feature.

## Features

- **Front Page** — Biggest risers and fallers, items below or above their usual price, best crafts, shrinking supply, busy days and your watchlist on one screen
- **Market Browser** — Combine expansion, category, subcategory, slot, rarity, crafting rank/use, profession, price, quantity and availability filters across the full catalog; sort results and return to a bookmarked search
- **Price Tracking** — Focused price and supply timelines, shareable range/realm links; hourly history, quantity-weighted daily rollups, and verified compressed archives
- **Flips** — Commodities below or above their usual price with how often similar moves paid off before, commodities to buy now and sell later in the week, at the weekend, on raid evenings or at the same hours every day, price gaps between realms for gear, pets and recipes, and in WoW Forever gear listed below what its random ending sells for, with what each ending is worth, and gear listed below its disenchanting materials. Star the realms you play on to see what to carry between them. Every list can be narrowed by type, slot, rarity and price
- **Economy** — Value, units and items listed and gold traded per day, for the whole market or one kind of item, and the WoW Token price since it is recorded
- **Sell rates** — How much of what was listed really sold in the last two weeks, for commodities and single items
- **Timing** — When gold and goods change hands, by hour and weekday, for each market
- **Item pages** — What 10, 100 or any other amount costs listing by listing, what a material is worth in each recipe against just selling it, the weekday and hour that are usually cheapest, and in WoW Forever the price in all four auction houses and the average disenchanting value
- **Battle Pets** — Every pet on sale with its price on your realm against the EU, and all listings of one pet
- **Watchlist** — Star items and pets, set prices to buy below and sell above, and let the browser tell you when one is reached while Copper is open; saved in the browser
- **Best Crafts** — Recipes across all professions ranked by profit and how much of the product sells, or by what each point of concentration earns at your own skill
- **Recipe Finder** — Compare all crafting scenarios side by side, search Midnight recipes by name or category, and sort by any column; filters survive a trip to recipe details. WoW Forever recipes show their skill range, cooldown and the pattern that teaches them
- **Craft Plan** — Save recipe scenarios and craft counts in your browser, adjust quantities, enter what you already have, craft a material when that is cheaper than buying it, and copy one combined shopping list, also for the Auctionator addon

Craft plans use fresh quotes for the selected connected realm and EU commodities.
They support up to 50 recipe choices and 10,000 crafts per choice. Estimates use
minimum output quantities, deduct the 5% auction cut from profit, and exclude
profession-stat procs. Commodities are priced for the whole amount, cheapest
listings first. Owned materials leave the shopping list but still count as a cost.
What one recipe in the plan makes for another is neither bought nor sold. Missing prices remain
unavailable; incomplete material requirements prevent copying a partial list.
There is no account. A code carries the watchlist and the plan to another device,
and clearing browser storage removes them. See [backend/README.md](backend/README.md) for a local synthetic-data
environment that needs no Blizzard credentials or production database.

## Architecture

| Component | Technology                 | Port |
| --------- | -------------------------- | ---- |
| Frontend  | Next.js + React (Node.js) | 3111 |
| Backend   | Hono (Bun)            | 4111 |
| Database  | PostgreSQL 16         | 5566 |

## Project Structure

```
wow-tools/
├── frontend/           # Next.js + React application
├── backend/            # Hono API server
├── game-data-parsed/   # In-game addon data (items, recipes)
├── docs/               # Project documentation
├── docker-compose.yml  # PostgreSQL and optional production app stack
└── .env                # Blizzard API credentials (not committed)
```

## Data Sources

- **Professions & Recipes**: Extracted from an in-game addon and parsed to JSON in `game-data-parsed/`
- **Market catalog**: Discovered from auction payloads and hydrated incrementally from Blizzard item metadata
- **Recipe details**: Concentration, skill ranges, cooldowns and disenchanting brackets from the game client through wago.tools, bundled by `bun run update-recipe-details`. Disenchanting chances are not published, so the ones known from Classic are used
- **Item expansions**: Bundled public Undermine Exchange metadata with explicit Unknown coverage; see [source and updates](docs/item-expansions.md)
- **Prices**: Blizzard Game Data API (commodities + connected-realm auctions), fetched hourly
- **Realms**: Blizzard API connected realm discovery

## Quick Start

### Prerequisites

- [Node.js 26.13.1 or newer](https://nodejs.org/) for the frontend
- [Bun](https://bun.sh) for the backend
- [Docker](https://www.docker.com/) for PostgreSQL
- Blizzard API credentials in `.env`:
  ```
  BLIZZARD_CLIENT_ID=your_client_id
  BLIZZARD_CLIENT_SECRET=your_client_secret
  ```

### Development

```bash
# Start PostgreSQL
docker compose up -d db

# Backend
cd backend
bun install
bun dev

# Frontend
cd frontend
npm ci
npm run dev
```

WoW Forever is a second instance of the same code. Run it next to the above to use the Retail / Forever switch:

```bash
# Backend: set DATABASE_URL to a database of its own, such as wowtools_forever
cd backend
GAME=forever bun run create-database
GAME=forever BACKEND_PORT=4113 bun dev

# Frontend: http://localhost:3112/forever, or /forever on the retail site
cd frontend
NEXT_PUBLIC_GAME=forever npm run dev -- -p 3112
```

### Production containers

Build the optimized frontend and backend images without starting them:

```bash
docker compose --profile app build
```

The `app` profile keeps the default `docker compose up` behavior database-only.

The backend automatically applies migrations, imports the bundled profession catalog when needed, refreshes current Blizzard auction data hourly, and hydrates newly discovered item names in bounded batches every five minutes. Current market tables are atomically replaced per scope; history is intentionally sampled and retained separately so normal reads stay small and fast. See [docs/deployment.md](docs/deployment.md) for production environment, readiness, reverse-proxy, and backup guidance.

Auction data is provided by Blizzard on an as-is basis. Copper is not affiliated with or endorsed by Blizzard Entertainment.

## Documentation

See [docs/plan.md](docs/plan.md) for the full project plan, database schema, and implementation roadmap.
