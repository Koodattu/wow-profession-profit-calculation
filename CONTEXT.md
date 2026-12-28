# Copper

Copper models EU auction markets and profession recipes for price comparison and crafting valuation. It covers two games, Retail and WoW Forever, as separate instances that share no items, recipes or prices.

## Language

**Current Market State**:
The latest successfully synchronized auction summaries for commodities and connected-realm items. Historical observations are not part of current market state.
_Avoid_: Latest prices, current snapshot

**Market Quote**:
A current price and availability summary for one item in one market scope: either EU commodities or a single connected realm.
_Avoid_: Price, market value

**Auction House** (WoW Forever):
One of the four EU markets collected: Alliance or Horde, on Normal or PvP. Forever has no realms, so each house is a region of its own with its own commodities and items.
_Avoid_: Realm, server

**Selected Realm Quote**:
The Market Quote for a realm-specific item in the user’s selected connected realm. A missing Selected Realm Quote remains missing rather than falling back to a regional estimate.
_Avoid_: Realm price

**EU Realm Benchmark**:
The unweighted arithmetic mean of each connected realm’s minimum current buyout, excluding connected realms where the item is not listed. The median of the same minimums accompanies it as the usual price of a realm item.
_Avoid_: EU average, region price

**Usual Price**:
The median daily price of a commodity over the last 14 days. Deviations, flips and price movements are measured against it.
_Avoid_: Average price, fair value

**Listing Outcome**:
How a listing that is gone ended: sold, expired or cancelled. Blizzard never publishes this, so it is worked out from two consecutive Market Observations and counted in units per item and day.
_Avoid_: Sale, transaction

**Sold a Day**:
Units counted as sold in Listing Outcomes. Until two days are counted, and only then, it is estimated from falls in the listed quantity.
_Avoid_: Volume, demand

**Sell Rate**:
The share of units that sold among all units whose listing ended in the last two weeks.
_Avoid_: Success rate, demand

**Ending** (WoW Forever):
The random suffix of a piece of gear, such as "of the Bear". Two endings of one item are different versions with their own price and Sell Rate.
_Avoid_: Enchantment, bonus

**Bulk Price**:
What a number of units costs when the cheapest listings are bought first. A vendor's price is its ceiling.
_Avoid_: Total price, average price

**Concentration Cost**:
Points that raise one craft from rank 1 to rank 2, by the share of the recipe's difficulty that the crafter's skill covers. Before anything Ingenuity gives back.
_Avoid_: Concentration price

**Habit**:
A weekday or server hour at which one commodity was cheap or dear week after week. Missing when its weeks disagree.
_Avoid_: Trend, forecast

**Own Realms** (Retail):
Connected realms the visitor starred because they play there. Stored in the browser and separate from the selected realm.
_Avoid_: Favourites

**Disenchant Value** (WoW Forever):
The average worth of the materials an item disenchants into, after the auction cut. An estimate, since Blizzard does not publish the chances.
_Avoid_: Disenchant price

**Market Day**:
The usual lowest price, average units listed and units sold of every item in one region, market and UTC day. Kept for good.
_Avoid_: Snapshot, rollup

**Listed Value**:
Every listed unit at its item's lowest price. A floor for what the listings ask, not what they are worth.
_Avoid_: Market cap, turnover

**Recipe Valuation**:
The set of Recipe Scenarios for one profession recipe in a market scope. It excludes auction fees and profession-stat effects unless explicitly stated.
_Avoid_: Recipe cost, profit calculation

**Recipe Scenario**:
A cost, output value, and gross-profit estimate for one reagent/output-rank combination or one salvage input. Values that depend on unavailable Market Quotes remain missing rather than using zero or partial inputs.
Pages show net profit instead: the output value after the 5% auction cut, less the cost.
_Avoid_: Rank result, calculation row

**Recipe Scenario Key**:
The stable identity of a Recipe Scenario: its reagent/output-rank pair for normal crafting, or its salvage input item for salvage recipes.
_Avoid_: Scenario index, card key

**Profession Catalog**:
The bundled profession, recipe, reagent, output, and salvage relationships used to construct Recipe Valuations. It shares item identities with Current Market State but does not own auction-only metadata.
_Avoid_: Static game data, game data import

**Auction Refresh**:
One complete attempt to fetch and atomically replace Current Market State for either EU commodities or one connected realm. A failed Auction Refresh preserves the previous Current Market State and records the failure.
_Avoid_: Auction sync, price update

**Market Refresh Cycle**:
One orchestration of Auction Refreshes for EU commodities and the connected realms currently known to Copper. It may succeed completely, succeed partially, fail, or be skipped.
_Avoid_: Full refresh, auction sync cycle

**Market Observation**:
The normalized, timestamped auction summaries produced by a successful Auction Refresh. One observation may replace Current Market State and may also be retained as history according to the history cadence.
_Avoid_: Snapshot, sync result
