"use client";

import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import Change from "@/components/Change";
import Hint from "@/components/Hint";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import Segmented from "@/components/Segmented";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import Sparkline from "@/components/Sparkline";
import WatchButton from "@/components/WatchButton";
import { MAX_OWN_REALMS, ownRealms } from "@/lib/own-realms";
import { fetchCommodityFlips, fetchRealmFlips, type FlipDirection, type RealmFlip, type TrackRecord } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { setQuery } from "@/lib/set-query";
import { useSelectedRealm } from "@/lib/selected-realm";
import { DAYS_NEEDED, earlyText } from "@/lib/early-days";
import { SELL_RATE_TIP, SOLD_TIP, soldText } from "@/lib/sales";
import { useApi } from "@/lib/use-api";
import { NO_FILTERS, useFlipFilters } from "./flip-query";
import FlipFilters, { NoFlips } from "./FlipFilters";
import { FlipsPage, percent, SellRateCell, Unknown, whole } from "./FlipsPage";
import DisenchantFlips from "./DisenchantFlips";
import GearFlips from "./GearFlips";
import TimeFlips from "./TimeFlips";

type View = "dips" | "spikes" | "time" | "gear" | "disenchant" | "realms";
const COMMODITY_VIEWS: ReadonlyArray<readonly [View, string]> = [["dips", "Buy low"], ["spikes", "Sell high"], ["time", "By time"]];
const VIEWS: ReadonlyArray<readonly [View, string]> = FOREVER ? [["gear", "Gear"], ...COMMODITY_VIEWS, ["disenchant", "Disenchant"]] : [...COMMODITY_VIEWS, ["realms", "Between realms"]];
const FIRST_VIEW = VIEWS[0][0];
const KINDS = [["", "Everything"], ["gear", "Gear"], ["pets", "Pets"], ["recipes", "Recipes"], ["other", "Other"]] as const;
const DEFAULT_BUDGET = "100000";

export default function FlippingClient() {
  const params = useSearchParams();
  const view = VIEWS.find(([key]) => key === params.get("view"))?.[0] ?? FIRST_VIEW;
  const from = `?from=${encodeURIComponent(`/flipping${params.size ? `?${params}` : ""}`)}`;
  const head = <><h1 className="font-title mr-2 text-lg leading-none">Flips</h1>
    <Segmented<View> label="Kind of flip" options={VIEWS} value={view} onChange={(next) => setQuery({ ...NO_FILTERS, sell: null, view: next === FIRST_VIEW ? null : next })} /></>;
  switch (view) {
    case "realms": return <RealmFlips head={head} from={from} />;
    case "time": return <TimeFlips head={head} from={from} />;
    case "disenchant": return <DisenchantFlips head={head} from={from} />;
    case "gear": return <GearFlips head={head} from={from} />;
    default: return <CommodityFlips key={view} view={view} head={head} from={from} />;
  }
}

function bandLabel({ from, to }: TrackRecord) {
  return to <= 0 ? from <= -1 ? `${percent(-to)} or more below` : `${percent(-to)} to ${percent(-from)} below`
    : to > 5 ? `${percent(from)} or more above` : `${percent(from)} to ${percent(to)} above`;
}

/** How often this kind of flip worked in recorded history, beside how often the same thing happened on ordinary days. */
function PastResults({ rows, dips }: { rows: TrackRecord[]; dips: boolean }) {
  if (!rows.length) return null;
  return <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-border px-3 py-2 text-[13px]">
    <span className="text-muted">{dips ? "Resold at a profit within a week" : "Cheaper a week later"}</span>
    {rows.map((row) => <span key={row.from}>
      <span className="text-muted"><Hint tip={`${row.cases.toLocaleString("en-GB")} cases in the last four months.`}>{bandLabel(row)}</Hint> </span><strong className="text-positive">{percent(row.rate)}</strong>
    </span>)}
    <span className="text-muted">Ordinary days <strong className="text-foreground">{percent(rows[0].normalRate)}</strong></span>
  </div>;
}

function CommodityFlips({ view, head, from }: { view: "dips" | "spikes"; head: ReactNode; from: string }) {
  const { filters, key } = useFlipFilters();
  const flips = useApi(`commodities:${key}`, () => fetchCommodityFlips(filters));
  const dips = view === "dips";
  const [sort, setSort] = useState<SortState>({ key: dips ? "profit" : "turnover", direction: "desc" });
  const { data } = flips;
  const list = data?.[view];
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  return <FlipsPage head={<>{head}<FlipFilters choices={list?.choices} priced={dips} /></>}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data || !list ? <Notice>Looking for flips…</Notice> : <>
      {data.days >= DAYS_NEEDED && <PastResults rows={data.record?.[view] ?? []} dips={dips} />}
      {list.rows.length === 0 ? data.days < DAYS_NEEDED ? <Notice>{earlyText(data.days)}</Notice> : <NoFlips>{dips ? "Nothing sells far enough below its usual price right now." : "Nothing sells far above its usual price right now."}</NoFlips>
        : <div className={`scroll-area ${flips.loading ? "opacity-60" : ""}`} role="region" aria-label={dips ? "Commodities below their usual price" : "Commodities above their usual price"} tabIndex={0}>
          <table className="grid-table sticky-head min-w-[1000px]">
            <thead><tr>
              <th scope="col" className="w-8 px-1 max-sm:hidden"><span className="sr-only">Watch</span></th>
              <SortHeader label="Item" className="name-column" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
              {dips ? <>
                {header("Buy at", "buyPrice", "The price that covers the cheapest tenth of the supply.")}
                {header("Sell at", "sellPrice", "The lower of its 14-day and 30-day usual prices.")}
                {header("Profit each", "profitPerUnit", "After the 5% auction cut.")}
                {header("Return", "roi", "Profit against the gold you put in.")}
                {header("Units", "units", "A tenth of the supply or of a day's sales. More than this starts to move the price.")}
                {header("Total profit", "profit", "Profit each times units.")}
              </> : <>
                {header("Price now", "price")}
                {header("Usual", "typical", "Median daily price of the last 14 days.")}
                {header("Above usual", "deviation")}
              </>}
              {header("Week", "change7d")}
              {header("Sold a day", "movedPerDay", SOLD_TIP)}
              {header("Listed", "quantity")}
              <th scope="col">30 days</th>
            </tr></thead>
            <tbody>{dips
              ? sortRows(data.dips.rows, sort, (row, key) => key === "name" ? row.item.name : { ...row.stats, ...row }[key as "profit"]).map((row) => <tr key={row.item.id}>
                <td className="px-1 max-sm:hidden"><WatchButton itemId={row.item.id} name={row.item.name} /></td>
                <td className="item-cell"><ItemLink item={row.item} href={`/items/${row.item.id}${from}`} /></td>
                <td className="num font-medium"><Money value={row.buyPrice} /></td><td className="num"><Money value={row.sellPrice} /></td>
                <td className="num"><Money value={row.profitPerUnit} signed /></td><td className="num">{percent(row.roi)}</td>
                <td className="num">{whole(row.units)}</td><td className="num font-medium"><Money value={row.profit} signed /></td>
                <Shared stats={row.stats} />
              </tr>)
              : sortRows(data.spikes.rows, sort, (row, key) => key === "name" ? row.item.name : { ...row.stats, ...row }[key as "deviation"]).map((row) => <tr key={row.item.id}>
                <td className="px-1 max-sm:hidden"><WatchButton itemId={row.item.id} name={row.item.name} /></td>
                <td className="item-cell"><ItemLink item={row.item} href={`/items/${row.item.id}${from}`} /></td>
                <td className="num font-medium"><Money value={row.stats.price} /></td><td className="num"><Money value={row.stats.typical} /></td>
                <td className="num font-medium"><Change value={row.deviation} /></td>
                <Shared stats={row.stats} />
              </tr>)}
            </tbody>
          </table>
        </div>}
    </>}
  </FlipsPage>;
}

function Shared({ stats }: { stats: { change7d: number | null; movedPerDay: number | null; quantity: number; spark: (number | null)[] } }) {
  return <>
    <td className="num"><Change value={stats.change7d} /></td>
    <td className="num">{stats.movedPerDay === null ? <Unknown /> : soldText(stats.movedPerDay)}</td><td className="num">{whole(stats.quantity)}</td><td><Sparkline values={stats.spark} width={120} /></td>
  </>;
}

const flipName = (row: RealmFlip) => row.pet?.name ?? row.item.name;

function RealmFlips({ head, from }: { head: ReactNode; from: string }) {
  const params = useSearchParams();
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const requested = params.get("direction");
  const direction: FlipDirection = requested === "from" || requested === "between" ? requested : "to";
  const { value: own } = ownRealms.use();
  const others = own.filter((id) => id !== realmId);
  const lonely = direction === "between" && others.length === 0;
  const kind = KINDS.find(([key]) => key === params.get("kind"))?.[0] ?? "";
  const { filters, key: filterKey } = useFlipFilters(DEFAULT_BUDGET);
  // The server's order weighs profit by how often the item sells.
  const [sort, setSort] = useState<SortState>({ key: "rank", direction: "desc" });
  const flips = useApi(realmId === null || lonely ? null : `${realmId}:${direction}:${direction === "between" ? others : ""}:${kind}:${filterKey}`,
    () => fetchRealmFlips(realmId!, direction, kind || undefined, filters, direction === "between" ? others : undefined));
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  const mine = realm.options.find((option) => option.id === realmId)?.label ?? "my realm";
  const realmName = (id: number | null) => {
    const option = realm.options.find((entry) => entry.id === id);
    if (!option) return <span className="text-muted">Any realm</span>;
    return option.label === option.fullLabel ? option.label : <Hint tip={option.fullLabel}>{option.label}</Hint>;
  };
  const rows = flips.data ? sort.key === "rank" ? flips.data.rows : sortRows(flips.data.rows, sort, (row, key) => key === "name" ? flipName(row) : key === "sellRate" ? row.sales?.sellRate : row[key as "profit"]) : null;
  return <FlipsPage head={<>{head}
    <Segmented<FlipDirection> label="Direction" options={[["to", `Sell on ${mine}`], ["from", `Buy on ${mine}`], ["between", "Between my realms"]]} value={direction} onChange={(next) => setQuery({ direction: next === "to" ? null : next })} />
    <Segmented label="Item type" options={KINDS} value={kind} onChange={(next) => setQuery({ kind: next || null })} />
    <FlipFilters choices={flips.data?.choices} defaultBudget={DEFAULT_BUDGET} /></>}>
    {realm.status === "selection-required" ? <Notice>Pick your realm at the top to compare it with the others.</Notice>
      : lonely ? <Notice>Open the realm menu at the top and star the other realms you play on, up to {MAX_OWN_REALMS}. Then this shows what to carry between them.</Notice>
      : flips.failed || realm.status === "error" ? <Notice alert retry={flips.retry}>Flips did not load.</Notice>
      : !rows ? <Notice>Comparing realms…</Notice>
      : rows.length === 0 ? <NoFlips defaultBudget={DEFAULT_BUDGET}>No price gap is big enough with these choices.</NoFlips>
      : <div className={`scroll-area ${flips.loading ? "opacity-60" : ""}`} role="region" aria-label="Price gaps between realms" tabIndex={0}>
        <table className="grid-table sticky-head min-w-[1000px]">
          <thead><tr>
            <SortHeader label="Item" className="name-column" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
            {header("Item level", "itemLevel")}
            <th scope="col">Buy on</th>{header("Buy at", "buyPrice")}
            <th scope="col">Sell on</th>{header("Sell at", "sellPrice", "What sellers on a quarter of the realms ask or less, or the cheapest listing where you sell, whichever is lower.")}
            {header("Cheapest there", "competing", "Lowest listing on the realm you sell on. Empty means nobody sells it there.")}
            {header("Profit", "profit", "After the 5% auction cut.")}
            {header("Return", "roi", "Profit against the gold you put in.")}
            {header("Sell rate", "sellRate", SELL_RATE_TIP)}
            {header("Realms", "realms", "Realms that list this exact version now. More realms make the price more trustworthy.")}
          </tr></thead>
          <tbody>{rows.map((row) => <tr key={`${row.item.id}:${row.variantId}:${row.buyRealmId}`}>
            <td className="item-cell"><ItemLink item={row.pet ? { id: row.item.id, name: row.pet.name, icon: row.pet.icon, itemQuality: row.pet.quality } : row.item} href={`/items/${row.item.id}${from}&scope=eu${row.pet ? `&pet=${encodeURIComponent(row.pet.name)}` : ""}`}>
              {row.pet?.level != null && <span className="flex-none text-xs text-muted">Level {row.pet.level} pet</span>}
            </ItemLink></td>
            <td className="num">{row.itemLevel ?? <span className="text-muted">–</span>}</td>
            <td>{realmName(row.buyRealmId)}</td><td className="num font-medium"><Money value={row.buyPrice} /></td>
            <td>{realmName(row.sellRealmId)}</td><td className="num"><Money value={row.sellPrice} /></td>
            <td className="num text-muted"><Money value={row.competing} /></td>
            <td className="num font-medium"><Money value={row.profit} signed /></td><td className="num">{percent(row.roi)}</td><SellRateCell value={row.sales?.sellRate} /><td className="num">{row.realms}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </FlipsPage>;
}
