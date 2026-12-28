"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import HistoryLineChart from "@/app/HistoryLineChart";
import Change from "@/components/Change";
import Hint from "@/components/Hint";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import Segmented from "@/components/Segmented";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import Sparkline, { hasShape } from "@/components/Sparkline";
import { fetchMarketTotals, fetchTokenHistory, type MarketPoint, type MarketType } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { RARITY_OPTIONS } from "@/lib/market-filters";
import { compactGold } from "@/lib/money";
import { setQuery } from "@/lib/set-query";
import { useApi } from "@/lib/use-api";

type Market = "all" | "commodity" | "realm";
type Span = "30" | "90" | "365" | "all";
const MARKETS: ReadonlyArray<readonly [Market, string]> = [["all", "All"], ["commodity", "Commodities"], ["realm", FOREVER ? "Gear and other" : "Realm items"]];
/** Retail has a long record of commodities and a short one of everything else. */
const DEFAULT_MARKET: Market = FOREVER ? "all" : "commodity";
const SPANS: ReadonlyArray<readonly [Span, string]> = [["30", "30d"], ["90", "90d"], ["365", "1y"], ["all", "All"]];
const DAY_MS = 86_400_000;

const VALUE_TIP = `Every listed unit at its item's lowest price.${FOREVER ? "" : " Prices above 2 million gold are left out."}`;
const TRADED_TIP = "Units sold at the item's lowest price. Estimated from listings that disappear.";
const gold = (copper: number) => `${compactGold(copper)}g`;
const whole = (value: number) => Math.round(value).toLocaleString("en-GB");
const typeName = (value: string | null | undefined) => value ?? "Unknown";
const typeId = (value: string | null | undefined) => value ?? "unknown";

export default function EconomyClient() {
  const params = useSearchParams();
  const market = MARKETS.find(([key]) => key === params.get("type"))?.[0] ?? DEFAULT_MARKET;
  const rarity = RARITY_OPTIONS.find(([key]) => /^\d$/.test(key) && key === params.get("rarity"))?.[0] ?? "";
  const category = params.get("category") ?? undefined;
  const subcategory = category === undefined ? undefined : params.get("subcategory") ?? undefined;
  const query = { type: market, category, subcategory, rarity: rarity || undefined };
  const totals = useApi(JSON.stringify(query), () => fetchMarketTotals(query));
  const { data } = totals;
  const select = (type: MarketType | null) => setQuery({ category: type && typeId(type.category), subcategory: type?.subcategory === undefined ? null : typeId(type.subcategory) });

  return <div className="panel fill-page">
    <div className="panel-head">
      <h1 className="font-title mr-2 text-lg leading-none">Economy</h1>
      <Segmented<Market> label="Market" options={MARKETS} value={market} onChange={(next) => setQuery({ type: next === DEFAULT_MARKET ? null : next, category: null, subcategory: null })} />
      <select aria-label="Rarity" className={`control px-2 ${rarity ? "border-accent/60" : ""}`} value={rarity} onChange={(event) => setQuery({ rarity: event.target.value || null })}>
        <option value="">Any rarity</option>
        {RARITY_OPTIONS.filter(([value]) => /^[0-7]$/.test(value)).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
    </div>
    {totals.failed ? <Notice alert retry={totals.retry}>The market totals did not load.</Notice>
      : !data ? <Notice>Adding up the market…</Notice>
      : data.types.length === 0 ? <Notice>{rarity ? "Nothing of this rarity is listed." : "The first totals show up after the next price update."}</Notice>
      : <div className={`fill-column gap-px bg-border lg:flex-row ${totals.loading ? "opacity-60" : ""}`}>
        <Types types={data.types} category={category} subcategory={subcategory} onSelect={select} />
        <Charts key={market} points={data.points} name={subcategory ?? category} market={market} category={category} subcategory={subcategory} rarity={rarity} />
      </div>}
  </div>;
}

function Types({ types, category, subcategory, onSelect }: { types: MarketType[]; category?: string; subcategory?: string; onSelect(type: MarketType | null): void }) {
  const [sort, setSort] = useState<SortState>({ key: "value", direction: "desc" });
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  const sorted = (rows: MarketType[], name: "category" | "subcategory") => sortRows(rows, sort, (row, key) => key === "name" ? typeName(row[name]) : row[key as "value"]);
  const children = sorted(types.filter((type) => type.subcategory !== undefined), "subcategory");
  const rows = sorted(types.filter((type) => type.subcategory === undefined), "category")
    .flatMap((type) => typeId(type.category) === category && children.length > 1 ? [type, ...children] : [type]);
  // A new game has no earlier weeks to compare with.
  const has = (key: "change7d" | "change30d" | "traded") => rows.some((type) => type[key] !== null);
  const [withWeek, withMonth, withTraded, withTrend] = [has("change7d"), has("change30d"), has("traded"), rows.some((type) => hasShape(type.spark))];
  const full = withWeek && withTraded;
  return <div className={`fill-column min-w-0 bg-card ${full ? "lg:max-w-[48%]" : "lg:max-w-[28rem]"}`}>
    <div className="scroll-area" role="region" aria-label="Types of items" tabIndex={0}>
      <table className={`grid-table sticky-head ${full ? "min-w-[620px]" : ""}`}>
        <thead><tr>
          <SortHeader label="Type" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
          {header("Listed value", "value", VALUE_TIP)}
          {withWeek && header("Week", "change7d", "Listed value against a week ago.")}
          {withMonth && header("Month", "change30d", "Listed value against a month ago.")}
          {withTraded && header("Traded a day", "traded", `${TRADED_TIP} Average of the last week.`)}
          {header("Units", "units")}
          {header("Items", "items", "Different items listed.")}
          {withTrend && <th scope="col" className="lg:max-[100rem]:hidden">30 days</th>}
        </tr></thead>
        <tbody>
          {rows.map((type) => {
            const child = type.subcategory !== undefined;
            const active = child ? typeId(type.subcategory) === subcategory : typeId(type.category) === category && subcategory === undefined;
            const name = typeName(child ? type.subcategory : type.category);
            return <tr key={`${type.category}:${child ? typeId(type.subcategory) : ""}`} className={active ? "bg-card-hover" : ""}>
              <th scope="row" className={child ? "pl-7" : ""}><button type="button" aria-pressed={active} onClick={() => onSelect(active && !child ? null : active ? { ...type, subcategory: undefined } : type)}
                className={`row-link flex h-full w-full items-center text-left ${active ? "font-semibold" : child ? "font-normal text-muted" : "font-normal"}`}>{name}</button></th>
              <td className="num font-medium"><Money value={type.value} compact /></td>
              {withWeek && <td className="num"><Change value={type.change7d} /></td>}
              {withMonth && <td className="num"><Change value={type.change30d} /></td>}
              {withTraded && <td className="num"><Money value={type.traded} compact /></td>}
              <td className="num">{whole(type.units)}</td><td className="num">{whole(type.items)}</td>
              {withTrend && <td className="lg:max-[100rem]:hidden"><Sparkline values={type.spark} width={96} /></td>}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </div>;
}

const VALUE = { key: "value", label: "Listed value", color: "var(--accent)" } as const;
const TRADED = { key: "traded", label: "Gold traded a day", color: "var(--chart-secondary)", type: "bar" } as const;
const UNITS = [{ key: "units", label: "Units listed", color: "var(--muted)", type: "bar" as const }];
const TOKEN = [{ key: "price", label: "WoW Token", color: "var(--accent)" }];
const ITEMS = [{ key: "items", label: "Items listed", color: "var(--accent)" }];

function Charts({ points, name, market, category, subcategory, rarity }: { points: MarketPoint[]; name?: string; market: Market; category?: string; subcategory?: string; rarity: string }) {
  const [span, setSpan] = useState<Span>("all");
  const title = name === "unknown" ? "Unknown" : name ?? (market === "all" ? "Whole market" : MARKETS.find(([key]) => key === market)![1]);
  const last = points.at(-1);
  const token = useApi(FOREVER || category !== undefined || rarity ? null : "token", fetchTokenHistory);
  const from = span === "all" || !last ? -Infinity : Date.parse(last.day) - Number(span) * DAY_MS;
  const tokens = (token.data ?? []).filter((point) => Date.parse(point.time) >= from);
  const data = points.filter((point) => Date.parse(point.day) >= from).map(({ day, ...point }) => ({ time: day, ...point }));
  const filters = new URLSearchParams({ ...(market === "all" ? {} : { type: market }), ...(category ? { category } : {}), ...(subcategory ? { subcategory } : {}), ...(rarity ? { rarity } : {}) });
  const withTraded = data.filter((point) => point.traded !== null).length > 1;
  return <section className="fill-column min-w-0 bg-card" aria-labelledby="economy-title">
    <div className="panel-head">
      <h2 id="economy-title" className="mr-auto">{title}</h2>
      <Link href={`/items${filters.size ? `?${filters}` : ""}`} className="text-xs text-accent hover:underline">Show items</Link>
      <Segmented<Span> label="History range" options={SPANS} value={span} onChange={setSpan} />
    </div>
    <div className="scroll-area flex flex-col p-3">
      {last && <dl className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
        <Fact label="Listed value" tip={VALUE_TIP}><Money value={last.value} compact /></Fact>
        <Fact label="Units"><strong className="font-medium">{whole(last.units)}</strong></Fact>
        <Fact label="Items"><strong className="font-medium">{whole(last.items)}</strong></Fact>
      </dl>}
      {data.length < 2 ? <Notice>The charts need a second day of prices.</Notice> : <div className="grid flex-[1_0_auto] gap-4 *:min-w-0 xl:grid-cols-2 xl:grid-rows-[3fr_2fr] xl:*:first:col-span-2">
        <HistoryLineChart range="6m" data={data} title={withTraded ? "Gold" : "Listed value"} formatValue={gold} series={withTraded ? [TRADED, VALUE] : [VALUE]} />
        <HistoryLineChart range="6m" data={data} title="Units listed" formatValue={(value) => compactGold(value * 10_000)} series={UNITS} />
        <HistoryLineChart range="6m" data={data} title="Items listed" formatValue={whole} series={ITEMS} />
        {tokens.length > 1 && <div className="xl:col-span-2"><HistoryLineChart pinSpikes range={Date.parse(tokens.at(-1)!.time) - Date.parse(tokens[0].time) > 14 * DAY_MS ? "6m" : "14d"} data={tokens} title="WoW Token" formatValue={gold} series={TOKEN} /></div>}
      </div>}
    </div>
  </section>;
}

function Fact({ label, tip, children }: { label: string; tip?: string; children: React.ReactNode }) {
  return <div className="flex gap-1.5"><dt className="text-muted">{tip ? <Hint tip={tip}>{label}</Hint> : label}</dt><dd>{children}</dd></div>;
}
