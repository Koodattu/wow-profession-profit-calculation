"use client";

import { useState, type ReactNode } from "react";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import { fetchGearFlips, type Ending, type EndingLevel, type GearFlip } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useFlipFilters } from "./flip-query";
import FlipFilters, { NoFlips } from "./FlipFilters";
import { FlipsPage, percent, SellRateCell, Unknown, whole } from "./FlipsPage";

const DAYS_NEEDED = 2;
/** An ending that sold only a few times would top the list by luck. */
const MIN_SOLD = 10;
const SELL_RATE_TIP = "Share of listings like this that sell. The rest expire or are cancelled.";

/** When two days will have been counted, in the visitor's own time. */
const firstFlips = (days: number) => new Date(Date.now() + (DAYS_NEEDED - days) * 86_400_000).toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" });

const fullName = ({ item, suffix }: GearFlip) => suffix ? `${item.name} ${suffix}` : item.name;
const timesText = (factor: number) => `${factor.toFixed(1)}×`;

/** Gear and other single items of WoW Forever, where the random ending decides the price. */
export default function GearFlips({ head, from }: { head: ReactNode; from: string }) {
  const { filters, key } = useFlipFilters();
  const flips = useApi(`gear:${key}`, () => fetchGearFlips(filters));
  const { data } = flips;
  return <FlipsPage head={<>{head}<FlipFilters choices={data?.choices} /></>}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data ? <Notice>Looking for flips…</Notice>
      : data.days < DAYS_NEEDED ? <Notice>Gear flips need two full days of counted sales. The first ones show up here {firstFlips(data.days)}.</Notice>
      : <div className="fill-column gap-px bg-border lg:flex-row">
        <Deals flips={data.flips} from={from} />
        {data.endings.length > 0 && <Endings endings={data.endings} ranges={data.levels} />}
      </div>}
  </FlipsPage>;
}

function Deals({ flips, from }: { flips: GearFlip[]; from: string }) {
  // The server's order weighs profit by how often the item sells.
  const [sort, setSort] = useState<SortState>({ key: "rank", direction: "desc" });
  const header = (label: string, name: string, tip?: string, first?: SortState["direction"]) =>
    <SortHeader label={label} name={name} tip={tip} first={first} sort={sort} onSort={setSort} />;
  const rows = sort.key === "rank" ? flips : sortRows(flips, sort, (row, key) => key === "name" ? fullName(row) : row[key as "profit"]);
  return <div className="fill-column min-w-0 bg-card">{rows.length === 0 ? <NoFlips>Nothing is listed far enough below what it sells for right now.</NoFlips>
    : <div className="scroll-area" role="region" aria-label="Listings below what they sell for" tabIndex={0}>
      <table className="grid-table sticky-head min-w-[960px]">
        <thead><tr>
          <SortHeader label="Item" className="name-column" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
          {header("Buy at", "buyPrice", "Cheapest listing now.")}
          {header("Sell at", "sellPrice", "What it should sell for going by past sales, or the next cheapest listing if that is lower.")}
          {header("Profit", "profit", "After the 5% auction cut. The deposit for a listing that expires is not counted.")}
          {header("Return", "roi", "Profit against the gold you put in.")}
          {header("Sell rate", "sellRate", SELL_RATE_TIP)}
          {header("Ending", "factor", "Price against the same item with an average ending.")}
          {header("Item sold", "own", "Sales of this exact item here in the last two weeks.")}
          {header("Ending sold", "similar", "Sales of this ending on similar gear in all auction houses in the last two weeks. More sales make the price more trustworthy.")}
          {header("Others listed", "competing", "Listings you would compete with.", "asc")}
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={`${row.item.id}:${row.suffix}`}>
          <td className="item-cell"><ItemLink item={{ ...row.item, name: fullName(row) }} href={`/items/${row.item.id}${from}`} /></td>
          <td className="num font-medium"><Money value={row.buyPrice} /></td><td className="num"><Money value={row.sellPrice} /></td>
          <td className="num font-medium"><Money value={row.profit} signed /></td><td className="num">{percent(row.roi)}</td>
          <SellRateCell value={row.sellRate} />
          <td className="num">{row.factor === null ? <Unknown /> : timesText(row.factor)}</td>
          <td className="num">{whole(row.own)}</td><td className="num">{row.suffix ? whole(row.similar) : <Unknown />}</td>
          <td className="num">{row.competing}</td>
        </tr>)}</tbody>
      </table>
    </div>}</div>;
}

function Endings({ endings, ranges }: { endings: Ending[]; ranges: [from: number, to: number][] }) {
  const [range, setRange] = useState(0);
  const [sort, setSort] = useState<SortState>({ key: "factor", direction: "desc" });
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  const rows = endings.flatMap(({ suffix, levels }) => levels[range] && levels[range].sold >= MIN_SOLD ? [{ suffix, ...levels[range] }] : []);
  return <div className="flex min-h-0 flex-col bg-card lg:w-[460px] lg:flex-none">
    <div className="flex items-center justify-between gap-3 px-3 py-1.5">
      <h2 id="endings-title" className="font-title text-sm">What endings are worth</h2>
      <select aria-label="Item level" className="control px-2" value={range} onChange={(event) => setRange(Number(event.target.value))}>
        {ranges.map(([from, to], index) => <option key={from + ":" + to} value={index}>{index === 0 ? "All item levels" : `Item level ${from} to ${to}`}</option>)}
      </select>
    </div>
    <div className="scroll-area" role="region" aria-labelledby="endings-title" tabIndex={0}>
      <table className="grid-table sticky-head">
        <thead><tr>
          <SortHeader label="Ending" name="suffix" first="asc" numeric={false} sort={sort} onSort={setSort} />
          {header("Worth", "factor", "Price against the same item with an average ending.")}
          {header("Sells for", "price", "Average sale price.")}
          {header("Sell rate", "sellRate", SELL_RATE_TIP)}
          {header("Sold", "sold", "In all auction houses in the last two weeks.")}
        </tr></thead>
        <tbody>{sortRows(rows, sort, (row, key) => row[key as keyof EndingLevel]).map((row) => <tr key={row.suffix}>
          <td>{row.suffix}</td><td className="num font-medium">{timesText(row.factor)}</td><td className="num"><Money value={row.price} /></td>
          <SellRateCell value={row.sellRate} /><td className="num">{whole(row.sold)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}
