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
import { fetchCommodityFlips, fetchRealmFlips, type FlipDirection, type RealmFlip, type TrackRecord } from "@/lib/api";
import { useSelectedRealm } from "@/lib/selected-realm";
import { useApi } from "@/lib/use-api";

type View = "dips" | "spikes" | "realms";
const VIEWS = [["dips", "Buy low"], ["spikes", "Sell high"], ["realms", "Between realms"]] as const satisfies ReadonlyArray<readonly [View, string]>;
const KINDS = [["", "Everything"], ["gear", "Gear"], ["pets", "Pets"], ["recipes", "Recipes"], ["other", "Other"]] as const;
const GOLD = 10_000;
const DEFAULT_BUDGET = "100000";
const BUDGETS = [["1000", "Up to 1k gold"], ["10000", "Up to 10k gold"], ["100000", "Up to 100k gold"], ["1000000", "Up to 1M gold"], ["any", "Any price"]] as const;

const percent = (value: number) => `${Math.round(value * 100)}%`;
const whole = (value: number) => Math.round(value).toLocaleString("en-GB");

function setQuery(changes: Record<string, string | null>) {
  const next = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  window.history.replaceState(null, "", `/flipping${next.size ? `?${next}` : ""}`);
}

export default function FlippingClient() {
  const params = useSearchParams();
  const view = VIEWS.find(([key]) => key === params.get("view"))?.[0] ?? "dips";
  const from = `?from=${encodeURIComponent(`/flipping${params.size ? `?${params}` : ""}`)}`;
  const head = <><h1 className="font-title mr-2 text-lg leading-none">Flips</h1>
    <Segmented<View> label="Kind of flip" options={VIEWS} value={view} onChange={(next) => setQuery({ view: next === "dips" ? null : next })} /></>;
  return view === "realms" ? <RealmFlips head={head} from={from} /> : <CommodityFlips key={view} view={view} head={head} from={from} />;
}

function Page({ head, children }: { head: ReactNode; children: ReactNode }) {
  return <div className="panel fill-page"><div className="panel-head">{head}</div>{children}</div>;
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
  const flips = useApi("commodities", fetchCommodityFlips);
  const dips = view === "dips";
  const [sort, setSort] = useState<SortState>({ key: dips ? "profit" : "turnover", direction: "desc" });
  const { data } = flips;
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  return <Page head={head}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data ? <Notice>Looking for flips…</Notice> : <>
      <PastResults rows={data.record?.[view] ?? []} dips={dips} />
      {data[view].length === 0 ? <Notice>{dips ? "Nothing sells far enough below its usual price right now." : "Nothing sells far above its usual price right now."}</Notice>
        : <div className="scroll-area" role="region" aria-label={dips ? "Commodities below their usual price" : "Commodities above their usual price"} tabIndex={0}>
          <table className="grid-table sticky-head min-w-[1000px]">
            <thead><tr>
              <th scope="col" className="w-8 px-1"><span className="sr-only">Watch</span></th>
              <SortHeader label="Item" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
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
              {header(dips ? "Worked before" : "Fell before", "rate", dips ? "How often similar dips could be resold at a profit within a week." : "How often similar spikes were cheaper a week later.")}
              {header("Week", "change7d")}
              {header("Gone a day", "movedPerDay", "Units that leave the auction house in a day. Most are sold, some are cancelled or expire.")}
              {header("Listed", "quantity")}
              <th scope="col">30 days</th>
            </tr></thead>
            <tbody>{dips
              ? sortRows(data.dips, sort, (row, key) => key === "name" ? row.item.name : { ...row.stats, ...row }[key as "profit"]).map((row) => <tr key={row.item.id}>
                <td className="px-1"><WatchButton itemId={row.item.id} name={row.item.name} /></td>
                <td className="max-w-80 min-w-56"><ItemLink item={row.item} href={`/items/${row.item.id}${from}`} /></td>
                <td className="num font-medium"><Money value={row.buyPrice} /></td><td className="num"><Money value={row.sellPrice} /></td>
                <td className="num"><Money value={row.profitPerUnit} signed /></td><td className="num">{percent(row.roi)}</td>
                <td className="num">{whole(row.units)}</td><td className="num font-medium"><Money value={row.profit} signed /></td>
                <Shared rate={row.rate} stats={row.stats} />
              </tr>)
              : sortRows(data.spikes, sort, (row, key) => key === "name" ? row.item.name : { ...row.stats, ...row }[key as "deviation"]).map((row) => <tr key={row.item.id}>
                <td className="px-1"><WatchButton itemId={row.item.id} name={row.item.name} /></td>
                <td className="max-w-80 min-w-56"><ItemLink item={row.item} href={`/items/${row.item.id}${from}`} /></td>
                <td className="num font-medium"><Money value={row.stats.price} /></td><td className="num"><Money value={row.stats.typical} /></td>
                <td className="num font-medium"><Change value={row.deviation} /></td>
                <Shared rate={row.rate} stats={row.stats} />
              </tr>)}
            </tbody>
          </table>
        </div>}
    </>}
  </Page>;
}

function Shared({ rate, stats }: { rate: number | null; stats: { change7d: number | null; movedPerDay: number | null; quantity: number; spark: (number | null)[] } }) {
  return <>
    <td className="num">{rate === null ? <span className="text-muted">–</span> : percent(rate)}</td><td className="num"><Change value={stats.change7d} /></td>
    <td className="num">{stats.movedPerDay === null ? "–" : whole(stats.movedPerDay)}</td><td className="num">{whole(stats.quantity)}</td><td><Sparkline values={stats.spark} width={120} /></td>
  </>;
}

const flipName = (row: RealmFlip) => row.pet?.name ?? row.item.name;

function RealmFlips({ head, from }: { head: ReactNode; from: string }) {
  const params = useSearchParams();
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const direction: FlipDirection = params.get("direction") === "from" ? "from" : "to";
  const kind = KINDS.find(([key]) => key === params.get("kind"))?.[0] ?? "";
  const budget = BUDGETS.find(([key]) => key === params.get("budget"))?.[0] ?? DEFAULT_BUDGET;
  const [sort, setSort] = useState<SortState>({ key: "profit", direction: "desc" });
  const flips = useApi(realmId === null ? null : `${realmId}:${direction}:${kind}:${budget}`,
    () => fetchRealmFlips(realmId!, direction, kind || undefined, budget === "any" ? undefined : Number(budget) * GOLD));
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  const mine = realm.options.find((option) => option.id === realmId)?.label ?? "my realm";
  const realmName = (id: number | null) => {
    const option = realm.options.find((entry) => entry.id === id);
    if (!option) return <span className="text-muted">Any realm</span>;
    return option.label === option.fullLabel ? option.label : <Hint tip={option.fullLabel}>{option.label}</Hint>;
  };
  const rows = flips.data ? sortRows(flips.data, sort, (row, key) => key === "name" ? flipName(row) : row[key as "profit"]) : null;
  return <Page head={<>{head}
    <Segmented<FlipDirection> label="Direction" options={[["to", `Sell on ${mine}`], ["from", `Buy on ${mine}`]]} value={direction} onChange={(next) => setQuery({ direction: next === "to" ? null : next })} />
    <Segmented label="Item type" options={KINDS} value={kind} onChange={(next) => setQuery({ kind: next || null })} />
    <label className="flex items-center gap-2 text-xs text-muted">Buy price
      <select className="control px-2" value={budget} onChange={(event) => setQuery({ budget: event.target.value === DEFAULT_BUDGET ? null : event.target.value })}>
        {BUDGETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label></>}>
    {realm.status === "selection-required" ? <Notice>Pick your realm at the top to compare it with the others.</Notice>
      : flips.failed || realm.status === "error" ? <Notice alert retry={flips.retry}>Flips did not load.</Notice>
      : !rows ? <Notice>Comparing realms…</Notice>
      : rows.length === 0 ? <Notice>No price gap is big enough with these choices.</Notice>
      : <div className={`scroll-area ${flips.loading ? "opacity-60" : ""}`} role="region" aria-label="Price gaps between realms" tabIndex={0}>
        <table className="grid-table sticky-head min-w-[1000px]">
          <thead><tr>
            <SortHeader label="Item" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
            {header("Item level", "itemLevel")}
            <th scope="col">Buy on</th>{header("Buy at", "buyPrice")}
            <th scope="col">Sell on</th>{header("Sell at", "sellPrice", "What sellers on a quarter of the realms ask or less, or the cheapest listing where you sell, whichever is lower.")}
            {header("Cheapest there", "competing", "Lowest listing on the realm you sell on. Empty means nobody sells it there.")}
            {header("Profit", "profit", "After the 5% auction cut.")}
            {header("Return", "roi", "Profit against the gold you put in.")}
            {header("Realms", "realms", "Realms that list this exact version now. More realms make the price more trustworthy.")}
          </tr></thead>
          <tbody>{rows.map((row) => <tr key={`${row.item.id}:${row.variantId}:${row.buyRealmId}`}>
            <td className="max-w-96 min-w-64"><ItemLink item={row.pet ? { id: row.item.id, name: row.pet.name, icon: row.pet.icon, itemQuality: row.pet.quality } : row.item} href={`/items/${row.item.id}${from}&scope=eu${row.pet ? `&pet=${encodeURIComponent(row.pet.name)}` : ""}`}>
              {row.pet?.level != null && <span className="flex-none text-xs text-muted">Level {row.pet.level} pet</span>}
            </ItemLink></td>
            <td className="num">{row.itemLevel ?? <span className="text-muted">–</span>}</td>
            <td>{realmName(row.buyRealmId)}</td><td className="num font-medium"><Money value={row.buyPrice} /></td>
            <td>{realmName(row.sellRealmId)}</td><td className="num"><Money value={row.sellPrice} /></td>
            <td className="num text-muted"><Money value={row.competing} /></td>
            <td className="num font-medium"><Money value={row.profit} signed /></td><td className="num">{percent(row.roi)}</td><td className="num">{row.realms}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </Page>;
}
