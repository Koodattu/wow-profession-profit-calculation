"use client";

import { useState, type ReactNode } from "react";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import WatchButton from "@/components/WatchButton";
import { fetchTimeFlips, type TimeFlipRow } from "@/lib/api";
import { earlyText } from "@/lib/early-days";
import { SOLD_TIP, soldText } from "@/lib/sales";
import { useApi } from "@/lib/use-api";
import { useFlipFilters } from "./flip-query";
import FlipFilters, { NoFlips } from "./FlipFilters";
import { FlipsPage, percent, Unknown, whole } from "./FlipsPage";

const DAYS_NEEDED = 7;
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

function valueOf(row: TimeFlipRow, key: string) {
  if (key === "name") return row.item.name;
  if (key === "worked") return row.wins / row.days;
  if (key === "movedPerDay") return row.stats.movedPerDay;
  return row[key as "profit"];
}

export default function TimeFlips({ head, from }: { head: ReactNode; from: string }) {
  const { filters, key } = useFlipFilters();
  const flips = useApi(`time:${key}`, () => fetchTimeFlips(filters));
  const [sort, setSort] = useState<SortState>({ key: "profit", direction: "desc" });
  const header = (label: string, name: string, tip?: string, first?: SortState["direction"]) =>
    <SortHeader label={label} name={name} tip={tip} first={first} sort={sort} onSort={setSort} />;
  const { data } = flips;
  return <FlipsPage head={<>{head}<FlipFilters choices={data?.choices} /></>}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data ? <Notice>Looking for flips…</Notice>
      : data.days < DAYS_NEEDED ? <Notice>{earlyText(data.days)}</Notice>
      : data.flips.length === 0 ? <NoFlips>Nothing changes price through the day reliably enough to beat the 5% auction cut.</NoFlips>
      : <div className={`scroll-area ${flips.loading ? "opacity-60" : ""}`} role="region" aria-label="Items that are cheaper at one time of day" tabIndex={0}>
        <table className="grid-table sticky-head min-w-[1100px]">
          <thead><tr>
            <th scope="col" className="w-8 px-1"><span className="sr-only">Watch</span></th>
            <SortHeader label="Item" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
            {header("Buy around", "buyHour", "Server time.", "asc")}
            {header("Buy at", "buyPrice", "Usual lowest price at that hour in the last week.")}
            {header("Sell around", "sellHour", "Server time.", "asc")}
            {header("Sell at", "sellPrice", "Usual lowest price at that hour in the last week.")}
            {header("Profit each", "profitPerUnit", "After the 5% auction cut.")}
            {header("Return", "roi", "What a typical day returned on the gold you put in.")}
            {header("Worked on", "worked", "Days with a profit after the cut. The hours were picked on other days than the ones counted here.")}
            {header("Units", "units", "A tenth of the supply or of a day's sales. More than this starts to move the price.")}
            {header("Total profit", "profit", "Profit each times units.")}
            {header("Sold a day", "movedPerDay", SOLD_TIP)}
            <th scope="col">Price by hour</th>
          </tr></thead>
          <tbody>{sortRows(data.flips, sort, valueOf).map((row) => <tr key={row.item.id}>
            <td className="px-1"><WatchButton itemId={row.item.id} name={row.item.name} /></td>
            <td className="max-w-80 min-w-56"><ItemLink item={row.item} href={`/items/${row.item.id}${from}`} /></td>
            <td className="num">{clock(row.buyHour)}</td><td className="num font-medium"><Money value={row.buyPrice} /></td>
            <td className="num">{row.sellHour < row.buyHour && <span className="mr-1.5 text-xs text-muted">next day</span>}{clock(row.sellHour)}</td><td className="num"><Money value={row.sellPrice} /></td>
            <td className="num"><Money value={row.profitPerUnit} signed /></td><td className="num">{percent(row.roi)}</td>
            <td className="num">{row.wins} of {row.days} days</td>
            <td className="num">{whole(row.units)}</td><td className="num font-medium"><Money value={row.profit} signed /></td>
            <td className="num">{row.stats.movedPerDay === null ? <Unknown /> : soldText(row.stats.movedPerDay)}</td>
            <td><HourBars row={row} /></td>
          </tr>)}</tbody>
        </table>
      </div>}
  </FlipsPage>;
}

const BAR = 5;
const HEIGHT = 24;

/** The day from midnight to midnight, each hour above or below the day's average price. */
function HourBars({ row }: { row: TimeFlipRow }) {
  const largest = Math.max(...row.profile.map(Math.abs), 0.01);
  return <svg width={24 * BAR} height={HEIGHT} role="img" className="flex-none"
    aria-label={`${percent(Math.abs(row.profile[row.buyHour]))} below the day's average at ${clock(row.buyHour)}, ${percent(Math.abs(row.profile[row.sellHour]))} above at ${clock(row.sellHour)}`}>
    {row.profile.map((value, hour) => {
      const height = Math.max(1, Math.abs(value) / largest * (HEIGHT / 2 - 1));
      return <rect key={hour} x={hour * BAR} width={BAR - 1} height={height} y={value < 0 ? HEIGHT / 2 : HEIGHT / 2 - height}
        fill={hour === row.buyHour ? "var(--positive)" : hour === row.sellHour ? "var(--accent)" : "var(--muted)"} opacity={hour === row.buyHour || hour === row.sellHour ? 1 : 0.45} />;
    })}
  </svg>;
}
