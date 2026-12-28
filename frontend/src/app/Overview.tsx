"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import Change from "@/components/Change";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import Panel, { Notice } from "@/components/Panel";
import Segmented from "@/components/Segmented";
import Sparkline from "@/components/Sparkline";
import WeekdayBars from "@/components/WeekdayBars";
import { useWatchlistPrices } from "@/features/watchlist-prices";
import { fetchBestCrafts, fetchMarketOverview, fetchMarketTiming, fetchMarketTotals, type CraftOpportunity, type ItemStats, type MarketOverview, type MoverPeriod, type Sector } from "@/lib/api";
import { DAYS_NEEDED, earlyMarketText } from "@/lib/early-days";
import { FOREVER } from "@/lib/game";
import { SECTOR_ICONS } from "@/lib/game-icons";
import { useSelectedRealm } from "@/lib/selected-realm";
import { WEEKDAY_NAMES } from "@/lib/server-time";
import { useApi } from "@/lib/use-api";

const ROWS = 10;
const PERIODS = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["quarter", "3 months"]] as const satisfies ReadonlyArray<readonly [MoverPeriod, string]>;
const CHANGE = { day: "change1d", week: "change7d", month: "change30d", quarter: "change90d" } as const satisfies Record<MoverPeriod, keyof ItemStats>;
const SORT = { day: "day", week: "week", month: "month", quarter: "quarter" } as const;

const percent = (value: number) => `${Math.round(value * 100)}%`;

export default function Overview() {
  const overview = useApi("overview", fetchMarketOverview);
  const [period, setPeriod] = useState<MoverPeriod>("week");
  const data = overview.data;

  if (overview.failed) return <div className="panel"><Notice alert retry={overview.retry}>The market did not load.</Notice></div>;

  if (data && data.days < DAYS_NEEDED) return <EarlyMarket days={data.days} />;
  const market = `/items?traded=true${FOREVER ? "" : "&expansion=12"}`;
  const movers = data?.movers?.[period];
  const periodSwitch = <div className="max-sm:order-1 max-sm:w-full"><Segmented<MoverPeriod> label="Compare with" options={PERIODS} value={period} onChange={setPeriod} /></div>;
  const moverHead = <><th scope="col">Item</th><th scope="col">30 days</th><th scope="col" className="num">Price</th><th scope="col" className="num">Change</th></>;
  return <div className="grid gap-3">
    <h1 className="sr-only">{FOREVER ? "WoW Forever" : "EU"} auction house today</h1>
    <Sectors sectors={data?.sectors} period={period} />
    <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
      <Panel title="Rising" actions={<>{periodSwitch}<More href={`${market}&sort=${SORT[period]}-desc`} label="All rising items" /></>}>
        <Rows rows={movers?.up} loading={overview.loading} empty="Nothing traded rose in this period." head={moverHead}>
          {({ item, stats }) => <><ItemCell item={item} /><td><Sparkline values={stats.spark} /></td><td className="num"><Money value={stats.price} /></td><td className="num"><Change value={stats[CHANGE[period]]} /></td></>}
        </Rows>
      </Panel>
      <Panel title="Falling" actions={<>{periodSwitch}<More href={`${market}&sort=${SORT[period]}-asc`} label="All falling items" /></>}>
        <Rows rows={movers?.down} loading={overview.loading} empty="Nothing traded fell in this period." head={moverHead}>
          {({ item, stats }) => <><ItemCell item={item} /><td><Sparkline values={stats.spark} /></td><td className="num"><Money value={stats.price} /></td><td className="num"><Change value={stats[CHANGE[period]]} /></td></>}
        </Rows>
      </Panel>
      <Panel title={<Hint title="Buy low" tip="Cheaper than its usual price of the last two weeks, by enough to cover the 5% cut on resale.">Buy low</Hint>} actions={<More href="/flipping" label="All dips" />}>
        <Rows rows={data?.dips} loading={overview.loading} empty="Nothing sells far enough below its usual price."
          head={<><th scope="col">Item</th><th scope="col" className="num">Buy</th><th scope="col" className="num">Usual</th><th scope="col" className="num">Profit</th></>}>
          {(row) => <><ItemCell item={row.item} /><td className="num"><Money value={row.buyPrice} /></td><td className="num text-muted"><Money value={row.sellPrice} /></td><td className="num text-positive">{percent(row.roi)}</td></>}
        </Rows>
      </Panel>
      <Panel title={<Hint title="Sell now" tip="At least 20% above the usual price and traded daily. Most prices this high come down within a week.">Sell now</Hint>} actions={<More href="/flipping?view=spikes" label="All spikes" />}>
        <Rows rows={data?.spikes} loading={overview.loading} empty="Nothing sells far above its usual price."
          head={<><th scope="col">Item</th><th scope="col" className="num">Now</th><th scope="col" className="num">Usual</th><th scope="col" className="num">Above</th></>}>
          {(row) => <><ItemCell item={row.item} /><td className="num"><Money value={row.stats.price} /></td><td className="num text-muted"><Money value={row.stats.typical} /></td><td className="num"><Change value={row.deviation} /></td></>}
        </Rows>
      </Panel>
      <BestCrafts />
      <Panel title={<Hint title="Running out" tip="Far fewer units listed than in the last two weeks. Prices often follow.">Running out</Hint>} actions={<More href={`${market}&sort=supply-asc`} label="All items running out" />}>
        <Rows rows={data?.shortages} loading={overview.loading} empty="No supply dropped noticeably."
          head={<><th scope="col">Item</th><th scope="col" className="num">Price</th><th scope="col" className="num">Listed</th><th scope="col" className="num">Supply</th></>}>
          {({ item, stats }) => <><ItemCell item={item} /><td className="num"><Money value={stats.price} /></td><td className="num text-muted">{stats.quantity.toLocaleString("en-GB")}</td><td className="num"><Change value={stats.supplyChange} /></td></>}
        </Rows>
      </Panel>
      {!FOREVER && <Rhythm />}
      <div className={FOREVER ? "grid md:col-span-2" : "contents"}><Watched /></div>
    </div>
  </div>;
}

const EARLY_ROWS = 26;
const GOLD = 10_000;

/** What can already be said about a market in its first days, before there are usual prices to compare with. */
function EarlyMarket({ days }: { days: number }) {
  const totals = useApi("totals", () => fetchMarketTotals({ type: "all" }));
  const types = totals.data?.types.filter((type) => type.subcategory === undefined).sort((a, b) => b.value - a.value);
  return <div className="grid gap-3">
    <h1 className="sr-only">{FOREVER ? "WoW Forever" : "EU"} auction house today</h1>
    <p className="panel px-3 py-2 text-muted">{earlyMarketText(days)}</p>
    <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
      <BestCrafts rows={EARLY_ROWS} perProfession={5} />
      <BestCrafts rows={EARLY_ROWS} perProfession={5} maxCost={GOLD} title="Cheap crafts" tip="The same, with materials for 1 gold or less." />
      <div className="grid gap-3 lg:max-2xl:col-span-2 lg:max-2xl:grid-cols-2">
        <Panel title="Market by type" actions={<More href="/economy" label="Economy" />}>
          {totals.failed ? <Notice alert retry={totals.retry}>The market totals did not load.</Notice> : <div className="overflow-x-auto"><table className="grid-table [&_td]:px-2 [&_th]:px-2 pointer-fine:[&_td]:h-[29px]">
            <thead><tr><th scope="col" className="w-32">Type</th><th scope="col" className="num">Listed value</th><th scope="col" className="num">Units</th><th scope="col" className="num">Items</th></tr></thead>
            <tbody>{types?.slice(0, 13).map((type) => <tr key={type.category}>
              <td><Link href={`/items?${new URLSearchParams({ category: type.category ?? "unknown" })}`} className="row-link">{type.category ?? "Unknown"}</Link></td>
              <td className="num"><Money value={type.value} compact /></td><td className="num">{Math.round(type.units).toLocaleString("en-GB")}</td><td className="num">{Math.round(type.items).toLocaleString("en-GB")}</td>
            </tr>)}</tbody>
          </table></div>}
        </Panel>
        <Watched rows={9} />
      </div>
    </div>
  </div>;
}

function More({ href, label }: { href: string; label: string }) {
  return <Link href={href} aria-label={label} className="grid size-7 place-items-center rounded text-muted hover:bg-card-hover hover:text-accent pointer-coarse:size-11">
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
  </Link>;
}

function ItemCell({ item }: { item: MarketOverview["shortages"][number]["item"] }) {
  return <td className="fill"><ItemLink item={item} /></td>;
}

function Rows<T extends { item: { id: number } }>({ rows, loading, empty, head, limit = ROWS, children }: {
  rows: T[] | undefined;
  loading: boolean;
  empty: string;
  head: ReactNode;
  limit?: number;
  children(row: T): ReactNode;
}) {
  if (!rows?.length) return <div style={{ minHeight: 30 + limit * 29 }}>{!loading && <Notice>{empty}</Notice>}</div>;
  // Half the rows are enough on a phone, where the panels stand one below another.
  return <div className="overflow-x-auto"><table className="grid-table max-sm:[&_tbody_tr:nth-child(n+6)]:hidden [&_td]:px-2 [&_th]:px-2 pointer-fine:[&_td]:h-[29px]">
    <thead><tr>{head}</tr></thead>
    <tbody>{rows.slice(0, limit).map((row) => <tr key={row.item.id}>{children(row)}</tr>)}</tbody>
  </table></div>;
}

const goods = (subcategory: string) => ({ category: "Trade Goods", subcategory });
/** Forever has no timing page yet, so its market types open as a list. */
const FOREVER_FILTERS: Record<string, Record<string, string>> = {
  herbs: goods("Herb"), metal: goods("Metal & Stone"), cloth: goods("Cloth"), leather: goods("Leather"), enchanting: goods("Enchanting"),
  parts: goods("Parts"), cooking: goods("Cooking"), potions: { category: "Consumable" }, food: { category: "Consumable", subcategory: "Food & Drink" },
};

const sectorChange = (sector: Sector, period: MoverPeriod) => period === "day" ? sector.change1d : period === "week" ? sector.change7d : sector.change30d;

function Sectors({ sectors, period }: { sectors: Sector[] | undefined; period: MoverPeriod }) {
  return <section aria-label="Markets by type" className={`grid min-h-[70px] gap-2 max-sm:auto-cols-[8.5rem] max-sm:grid-flow-col max-sm:overflow-x-auto max-sm:[scrollbar-width:none] sm:grid-cols-4 ${FOREVER ? "lg:grid-cols-9" : "lg:grid-cols-7 min-[104rem]:grid-cols-[repeat(13,minmax(0,1fr))]"}`}>
    {sectors?.map((sector) => <Link key={sector.id} href={FOREVER ? `/items?type=commodity&${new URLSearchParams(FOREVER_FILTERS[sector.id])}` : `/timing?sector=${sector.id}`} className="panel group flex flex-col gap-1 px-2.5 py-2 hover:bg-card-hover">
      <span className="flex items-center gap-1.5 text-xs text-muted group-hover:text-foreground"><ItemIcon icon={SECTOR_ICONS[sector.id]} size={18} /><span className="truncate">{sector.name}</span></span>
      <span className="flex items-center justify-between gap-2 text-sm font-semibold"><Change value={sectorChange(sector, period)} /><Sparkline values={sector.spark} width={58} height={18} /></span>
    </Link>)}
  </section>;
}

/** A few recipes that differ only by race or colour would otherwise fill the list. */
function varied(crafts: CraftOpportunity[] | null, most: number): CraftOpportunity[] | undefined {
  const perProfession = new Map<number, number>();
  return crafts?.filter(({ professionId }) => {
    const count = (perProfession.get(professionId) ?? 0) + 1;
    perProfession.set(professionId, count);
    return count <= most;
  });
}

function BestCrafts({ rows = ROWS, perProfession = 3, maxCost, title = "Best crafts", tip }: { rows?: number; perProfession?: number; maxCost?: number; title?: string; tip?: string }) {
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const crafts = useApi(realmId === null ? null : String(realmId), () => fetchBestCrafts(realmId!));
  const roomy = rows > ROWS;
  const affordable = maxCost === undefined ? crafts.data : crafts.data?.filter((craft) => craft.cost <= maxCost) ?? null;
  return <Panel title={<Hint title={title} tip={tip ?? `Ranked by what a crafter supplying 5% of daily sales would earn, after materials and the auction cut. ${perProfession === 3 ? "Three" : "Five"} per profession at most.`}>{title}</Hint>} actions={<More href="/professions" label="All crafts" />}>
    {realm.status === "selection-required" ? <Notice>Pick your realm at the top to see what is worth crafting.</Notice>
      : crafts.failed || realm.status === "error" ? <Notice alert retry={crafts.retry}>Crafts did not load.</Notice>
      : <Rows limit={rows} rows={varied(affordable, perProfession)} loading={crafts.loading || realmId === null} empty="No recipe makes a profit right now."
        head={<><th scope="col" className={roomy ? "w-56" : undefined}>Recipe</th><th scope="col" className="num">Cost</th>{roomy && <th scope="col" className="num max-sm:hidden">Sells for</th>}<th scope="col" className="num">Profit</th><th scope="col" className="num">Margin</th></>}>
        {(craft) => <>
          <td className={roomy ? "max-sm:w-full max-sm:max-w-0" : "fill"}><ItemLink item={{ ...craft.item, qualityRank: craft.hasRanks ? craft.item.qualityRank : null }} href={`/recipes/${craft.recipeId}`} /></td>
          <td className="num text-muted"><Money value={craft.cost} /></td>{roomy && <td className="num text-muted max-sm:hidden"><Money value={craft.revenue} /></td>}<td className="num"><Money value={craft.netProfit} signed /></td><td className="num">{percent(craft.margin)}</td>
        </>}
      </Rows>}
  </Panel>;
}

function Rhythm() {
  const timing = useApi("all", () => fetchMarketTiming("all"));
  const rows = timing.data?.weekdays ?? [];
  const all = rows.find((row) => row.id === "all");
  const peaks = rows.filter((row) => row.id !== "all").flatMap((row) => row.traded.flatMap((effect, day) => effect?.consistent && effect.value > 0 ? [{ row, day, value: effect.value }] : []))
    .sort((a, b) => b.value - a.value);
  const best = peaks.filter((peak, index) => peaks.findIndex((other) => other.row.id === peak.row.id) === index).slice(0, 4);
  return <Panel title={<Hint title="Busy days" tip="Gold changing hands on each weekday against an average day, from the last four months.">Busy days</Hint>} actions={<More href="/timing" label="Timing by day and hour" />}>
    {timing.failed ? <Notice alert retry={timing.retry}>Timing did not load.</Notice> : all && <div className="px-3 pb-2 pt-3">
      <WeekdayBars effects={all.traded} />
      <table className="grid-table mt-2 [&_td]:px-1 [&_th]:px-1"><thead><tr><th scope="col">Market</th><th scope="col">Best day</th><th scope="col" className="num">Traded</th></tr></thead><tbody>
        {best.map(({ row, day, value }) => <tr key={row.id}>
          <td className="fill"><Link href={`/timing?sector=${row.id}`} className="row-link flex items-center gap-2"><ItemIcon icon={SECTOR_ICONS[row.id]} size={20} />{row.name}</Link></td>
          <td className="text-muted">{WEEKDAY_NAMES[day]}</td><td className="num"><Change value={value} /></td>
        </tr>)}
      </tbody></table>
    </div>}
  </Panel>;
}

function Watched({ rows: limit = ROWS }: { rows?: number }) {
  const { ready, watched, rows, failed, retry, loading } = useWatchlistPrices();
  return <Panel title="Watchlist" actions={<More href="/watchlist" label="Open watchlist" />}>
    {failed ? <Notice alert retry={retry}>Watched prices did not load.</Notice>
      : ready && watched.length === 0 ? <Notice><p>Star an item to follow its price here.</p><Link href="/items" className="button mt-3">Find items</Link></Notice>
      : <Rows limit={limit} rows={rows} loading={!ready || loading} empty="These items are no longer sold."
        head={<><th scope="col">Item</th><th scope="col" className="num">Price</th><th scope="col" className="num">Usual</th><th scope="col" className="num">Week</th></>}>
        {({ item, reached }) => <><td className="fill"><ItemLink item={item} href={item.pet && `/items/${item.id}?pet=${encodeURIComponent(item.pet)}`} />{reached && <span className="sr-only">At your price</span>}</td>
          <td className={`num ${reached ? "bg-positive/15" : ""}`}><Money value={item.latestPrice?.minPrice} /></td><td className="num text-muted"><Money value={item.stats?.typical} /></td><td className="num"><Change value={item.stats?.change7d} /></td></>}
      </Rows>}
  </Panel>;
}
