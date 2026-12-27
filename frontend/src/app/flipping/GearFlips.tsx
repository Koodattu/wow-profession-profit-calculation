"use client";

import { useState, type ReactNode } from "react";
import Change from "@/components/Change";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import { fetchGearFlips, type Ending, type GearFlip } from "@/lib/api";
import { hoursText, SELL_RATE_TIP, SELLS_IN_TIP, SOLD_TIP, soldText } from "@/lib/sales";
import { useApi } from "@/lib/use-api";
import { useFlipFilters } from "./flip-query";
import FlipFilters, { NoFlips } from "./FlipFilters";
import { FlipsPage, percent, SellRateCell, Unknown } from "./FlipsPage";

const DAYS_NEEDED = 2;

const fullName = ({ item, suffix }: GearFlip) => suffix ? `${item.name} ${suffix}` : item.name;

function valueOf(row: GearFlip, key: string) {
  if (key === "name") return fullName(row);
  if (key === "sellRate" || key === "soldPerDay" || key === "hours") return row.sales[key];
  return row[key as "profit"];
}

/** Gear and other single items of WoW Forever, where the random ending decides the price. */
export default function GearFlips({ head, from }: { head: ReactNode; from: string }) {
  const { filters, key } = useFlipFilters();
  const flips = useApi(`gear:${key}`, () => fetchGearFlips(filters));
  const { data } = flips;
  return <FlipsPage head={<>{head}<FlipFilters choices={data?.choices} /></>}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data ? <Notice>Looking for flips…</Notice>
      : data.days < DAYS_NEEDED ? <Notice>Sales have been counted for less than three days. Flips show up here after that.</Notice>
      : <div className="fill-column gap-px bg-border lg:flex-row">
        <Deals flips={data.flips} from={from} />
        {data.endings.length > 0 && <Endings endings={data.endings} />}
      </div>}
  </FlipsPage>;
}

function Deals({ flips, from }: { flips: GearFlip[]; from: string }) {
  // The server's order weighs profit by how often the item sells.
  const [sort, setSort] = useState<SortState>({ key: "rank", direction: "desc" });
  const header = (label: string, name: string, tip?: string, first?: SortState["direction"]) =>
    <SortHeader label={label} name={name} tip={tip} first={first} sort={sort} onSort={setSort} />;
  const rows = sort.key === "rank" ? flips : sortRows(flips, sort, valueOf);
  return <div className="fill-column min-w-0 bg-card">{rows.length === 0 ? <NoFlips>Nothing is listed far enough below what it sells for right now.</NoFlips>
    : <div className="scroll-area" role="region" aria-label="Listings below their usual sale price" tabIndex={0}>
      <table className="grid-table sticky-head min-w-[900px]">
        <thead><tr>
          <SortHeader label="Item" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
          {header("Buy at", "buyPrice", "Cheapest listing now.")}
          {header("Sell at", "sellPrice", "What it usually sells for, or the next cheapest listing if that is lower.")}
          {header("Profit", "profit", "After the 5% auction cut. The deposit for a listing that expires is not counted.")}
          {header("Return", "roi", "Profit against the gold you put in.")}
          {header("Sell rate", "sellRate", SELL_RATE_TIP)}
          {header("Sold a day", "soldPerDay", SOLD_TIP)}
          {header("Sells in", "hours", SELLS_IN_TIP, "asc")}
          {header("Others listed", "competing", "Listings you would compete with.", "asc")}
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={`${row.item.id}:${row.suffix}:${row.buyPrice}`}>
          <td className="max-w-96 min-w-64"><ItemLink item={{ ...row.item, name: fullName(row) }} href={`/items/${row.item.id}${from}`} /></td>
          <td className="num font-medium"><Money value={row.buyPrice} /></td><td className="num"><Money value={row.sellPrice} /></td>
          <td className="num font-medium"><Money value={row.profit} signed /></td><td className="num">{percent(row.roi)}</td>
          <SellRateCell value={row.sales.sellRate} /><td className="num">{soldText(row.sales.soldPerDay)}</td>
          <td className="num">{row.sales.hours === null ? <Unknown /> : hoursText(row.sales.hours)}</td>
          <td className="num">{row.competing}</td>
        </tr>)}</tbody>
      </table>
    </div>}</div>;
}

function Endings({ endings }: { endings: Ending[] }) {
  const [sort, setSort] = useState<SortState>({ key: "sellRate", direction: "desc" });
  const header = (label: string, name: string, tip: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  return <div className="flex min-h-0 flex-col bg-card lg:w-[440px] lg:flex-none">
    <h2 id="endings-title" className="font-title px-3 py-2 text-sm">Which endings sell</h2>
    <div className="scroll-area" role="region" aria-labelledby="endings-title" tabIndex={0}>
      <table className="grid-table sticky-head">
        <thead><tr>
          <SortHeader label="Ending" name="suffix" first="asc" numeric={false} sort={sort} onSort={setSort} />
          {header("Sell rate", "sellRate", SELL_RATE_TIP)}
          {header("Sold a day", "soldPerDay", SOLD_TIP)}
          {header("Price", "premium", "Sale price against other endings of the same item.")}
        </tr></thead>
        <tbody>{sortRows(endings, sort, (row, key) => row[key as "sellRate"]).map((row) => <tr key={row.suffix}>
          <td>{row.suffix}</td><SellRateCell value={row.sellRate} /><td className="num">{soldText(row.soldPerDay)}</td>
          <td className="num">{row.premium === null ? <Unknown /> : <Change value={row.premium} />}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}
