"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import Sparkline from "@/components/Sparkline";
import WatchButton from "@/components/WatchButton";
import { fetchPriceMoves, fetchTimeFlips, type PriceMove, type SellWindow, type TimeFlipRow } from "@/lib/api";
import { earlyText } from "@/lib/early-days";
import { SOLD_TIP, soldText } from "@/lib/sales";
import { serverTime, WEEKDAYS } from "@/lib/server-time";
import { setQuery } from "@/lib/set-query";
import { useApi } from "@/lib/use-api";
import { useFlipFilters } from "./flip-query";
import FlipFilters, { NoFlips } from "./FlipFilters";
import { FlipsPage, percent, Unknown, whole } from "./FlipsPage";
import WeekPrices from "./WeekPrices";

const DAILY_DAYS_NEEDED = 7;
const FORECAST_DAYS_NEEDED = 21;
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const UNITS_TIP = "A tenth of the supply or of a day's sales. More than this starts to move the price.";
const SCHEDULES: ReadonlyArray<readonly [SellWindow | "daily", string]> = [
  ["any", "Sell any time this week"], ["weekend", "Sell at the weekend"], ["reset", "Sell on Wed or Thu evening"], ["daily", "Same hours every day"],
];

type Row = TimeFlipRow | PriceMove;

function valueOf(row: Row, key: string) {
  if (key === "name") return row.item.name;
  if (key === "movedPerDay") return row.stats.movedPerDay;
  return row[key as "profit"];
}

export default function TimeFlips({ head, from }: { head: ReactNode; from: string }) {
  const params = useSearchParams();
  const schedule = SCHEDULES.find(([key]) => key === params.get("sell"))?.[0] ?? "any";
  const top = <>{head}<select aria-label="When to sell" className="control px-2" value={schedule}
    onChange={(event) => setQuery({ sell: event.target.value === "any" ? null : event.target.value })}>
    {SCHEDULES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
  </select></>;
  return schedule === "daily" ? <DailyFlips head={top} from={from} /> : <WeekFlips sell={schedule} head={top} from={from} />;
}

/** Buy now and sell when the price should be highest. */
function WeekFlips({ sell, head, from }: { sell: SellWindow; head: ReactNode; from: string }) {
  const { filters, key } = useFlipFilters();
  const flips = useApi(`moves:${sell}:${key}`, () => fetchPriceMoves(sell, filters));
  const [sort, setSort] = useState<SortState>({ key: "rank", direction: "desc" });
  const header = (label: string, name: string, tip?: string, first?: SortState["direction"]) =>
    <SortHeader label={label} name={name} tip={tip} first={first} sort={sort} onSort={setSort} />;
  const { data } = flips;
  return <FlipsPage head={<>{head}<FlipFilters choices={data?.choices} /></>}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data ? <Notice>Looking for flips…</Notice> : <>
      {data.week && <WeekPrices values={data.week} />}
      {data.days < FORECAST_DAYS_NEEDED ? <Notice>{earlyText(data.days, "three weeks")}</Notice>
        : data.moves.length === 0 ? <NoFlips>Nothing is likely to rise enough by then to beat the 5% auction cut.</NoFlips>
        : <div className={`scroll-area ${flips.loading ? "opacity-60" : ""}`} role="region" aria-label="Items likely to sell for more within a week" tabIndex={0}>
          <table className="grid-table sticky-head min-w-[1100px]">
            <thead><tr>
              <th scope="col" className="w-8 px-1 max-sm:hidden"><span className="sr-only">Watch</span></th>
              <SortHeader label="Item" className="name-column" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
              {header("Buy now at", "buyPrice", "The price that covers the cheapest tenth of the supply.")}
              {header("Sell around", "sellAt", "When the price should be highest. Server time.", "asc")}
              {header("Sell at", "sellPrice", "Expected lowest price then, going by how far the item is from its usual price and how the market moves through the week.")}
              {header("Profit each", "profitPerUnit", "After the 5% auction cut.")}
              {header("Return", "roi", "Profit against the gold you put in.")}
              {header("Chance", "chance", "How often similar forecasts ended in a profit in the last five weeks.")}
              {header("Units", "units", UNITS_TIP)}
              {header("Total profit", "profit", "Profit each times units.")}
              {header("Sold a day", "movedPerDay", SOLD_TIP)}
              <th scope="col">Next 7 days</th>
            </tr></thead>
            <tbody>{(sort.key === "rank" ? data.moves : sortRows(data.moves, sort, valueOf)).map((row) => <tr key={row.item.id}>
              <NameCells row={row} from={from} />
              <td className="num font-medium"><Money value={row.buyPrice} /></td>
              <td className="num">{dayAndHour(row.sellAt)}</td><td className="num"><Money value={row.sellPrice} /></td>
              <ResultCells row={row} />
              <td><Sparkline values={row.path.map((change) => 1 + change)} width={120} /></td>
            </tr>)}</tbody>
          </table>
        </div>}
    </>}
  </FlipsPage>;
}

function dayAndHour(time: string) {
  const { weekday, hour } = serverTime(new Date(time));
  return `${WEEKDAYS[weekday]} ${clock(hour)}`;
}

function NameCells({ row, from }: { row: Row; from: string }) {
  return <><td className="px-1 max-sm:hidden"><WatchButton itemId={row.item.id} name={row.item.name} /></td>
    <td className="item-cell"><ItemLink item={row.item} href={`/items/${row.item.id}${from}`} /></td></>;
}

function ResultCells({ row }: { row: Row }) {
  return <><td className="num"><Money value={row.profitPerUnit} signed /></td><td className="num">{percent(row.roi)}</td>
    <td className="num">{row.chance === null ? <Unknown /> : percent(row.chance)}</td>
    <td className="num">{whole(row.units)}</td><td className="num font-medium"><Money value={row.profit} signed /></td>
    <td className="num">{row.stats.movedPerDay === null ? <Unknown /> : soldText(row.stats.movedPerDay)}</td></>;
}

/** Buy at one hour and sell at another, day after day. */
function DailyFlips({ head, from }: { head: ReactNode; from: string }) {
  const { filters, key } = useFlipFilters();
  const flips = useApi(`time:${key}`, () => fetchTimeFlips(filters));
  const [sort, setSort] = useState<SortState>({ key: "profit", direction: "desc" });
  const header = (label: string, name: string, tip?: string, first?: SortState["direction"]) =>
    <SortHeader label={label} name={name} tip={tip} first={first} sort={sort} onSort={setSort} />;
  const { data } = flips;
  return <FlipsPage head={<>{head}<FlipFilters choices={data?.choices} /></>}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data ? <Notice>Looking for flips…</Notice>
      : data.days < DAILY_DAYS_NEEDED ? <Notice>{earlyText(data.days)}</Notice>
      : data.flips.length === 0 ? <NoFlips>Nothing changes price through the day reliably enough to beat the 5% auction cut.</NoFlips>
      : <div className={`scroll-area ${flips.loading ? "opacity-60" : ""}`} role="region" aria-label="Items that are cheaper at one time of day" tabIndex={0}>
        <table className="grid-table sticky-head min-w-[1100px]">
          <thead><tr>
            <th scope="col" className="w-8 px-1 max-sm:hidden"><span className="sr-only">Watch</span></th>
            <SortHeader label="Item" className="name-column" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
            {header("Buy around", "buyHour", "Server time.", "asc")}
            {header("Buy at", "buyPrice", "Usual lowest price at that hour in the last week.")}
            {header("Sell around", "sellHour", "Server time.", "asc")}
            {header("Sell at", "sellPrice", "A careful guess: half of the usual difference between the two hours.")}
            {header("Profit each", "profitPerUnit", "After the 5% auction cut.")}
            {header("Return", "roi", "Profit against the gold you put in.")}
            {header("Chance", "chance", "Share of days likely to end in a profit. The hours were picked on other days than the ones counted here.")}
            {header("Units", "units", UNITS_TIP)}
            {header("Total profit", "profit", "Profit each times units.")}
            {header("Sold a day", "movedPerDay", SOLD_TIP)}
            <th scope="col">Price by hour</th>
          </tr></thead>
          <tbody>{sortRows(data.flips, sort, valueOf).map((row) => <tr key={row.item.id}>
            <NameCells row={row} from={from} />
            <td className="num">{clock(row.buyHour)}</td><td className="num font-medium"><Money value={row.buyPrice} /></td>
            <td className="num">{row.sellHour < row.buyHour && <span className="mr-1.5 text-xs text-muted">next day</span>}{clock(row.sellHour)}</td><td className="num"><Money value={row.sellPrice} /></td>
            <ResultCells row={row} />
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
