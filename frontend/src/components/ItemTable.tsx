"use client";

import type { ReactNode } from "react";
import type { ItemWithPrice } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { compactGold } from "@/lib/money";
import { SELL_RATE_TIP, sellRateText, SOLD_TIP, soldText } from "@/lib/sales";
import Change from "./Change";
import Hint from "./Hint";
import ItemLink from "./ItemLink";
import Money from "./Money";
import SortHeader, { type SortState } from "./SortHeader";
import Sparkline from "./Sparkline";
import WatchButton from "./WatchButton";

const HIDDEN_TYPES = new Set(["Non-equippable", "NON_EQUIP"]);
const typeName = (item: ItemWithPrice) => [item.itemSubclass ?? item.itemClass, item.inventoryType].filter((value) => value && !HIDDEN_TYPES.has(value)).join(", ");

const COLUMNS: ReadonlyArray<{ name: string; label: string; tip?: string }> = [
  { name: "price", label: "Price", tip: FOREVER ? "Cheapest listing now." : "Cheapest listing now. Commodities are EU-wide, other items are from your realm." },
  { name: "typical", label: "Usual", tip: FOREVER ? "Median daily price of the last 14 days." : "Median daily price of the last 14 days. Realm items use the median across EU realms." },
  { name: "usual", label: "Vs usual", tip: "How far the price is from its usual level." },
  { name: "day", label: "Day" },
  { name: "week", label: "Week" },
  { name: "month", label: "Month" },
  { name: "quarter", label: "3 months" },
  { name: "spark", label: "30 days" },
  { name: "quantity", label: "Listed", tip: "Units for sale now." },
  { name: "supply", label: "Supply", tip: "Units listed against the last 14 days." },
  { name: "sold", label: "Sold a day", tip: SOLD_TIP },
  { name: "sellrate", label: "Sell rate", tip: SELL_RATE_TIP },
  { name: "turnover", label: "Gold a day", tip: "Units sold a day at the usual price." },
];
const UNSORTED = new Set(["typical", "spark"]);
const UNTRACKED = new Set(["price", "typical", "usual", "quantity"]);
const SALES = new Set(["sold", "sellrate"]);
const whole = (value: number) => Math.round(value).toLocaleString("en-GB");

/** Shared by Market and Watchlist: one item a line, every number in its own sortable column. */
export default function ItemTable({ items, sort, onSort, href, label, extra }: {
  items: ItemWithPrice[];
  sort: SortState;
  onSort(next: SortState): void;
  href(item: ItemWithPrice): string;
  label: string;
  extra?: { head: ReactNode; cell(item: ItemWithPrice): ReactNode };
}) {
  // Gear and most collectibles have no recorded history, so a page of them needs no empty columns.
  const tracked = items.some((item) => item.stats);
  const sold = tracked || items.some((item) => item.sales);
  const columns = tracked ? COLUMNS : COLUMNS.filter(({ name }) => UNTRACKED.has(name) || (sold && SALES.has(name)));
  return <table className={`grid-table sticky-head ${tracked ? "min-w-[1310px]" : ""}`} aria-label={label}>
    <thead><tr>
      <th scope="col" className="w-8 px-1"><span className="sr-only">Watch</span></th>
      <SortHeader label="Item" name="name" sort={sort} onSort={onSort} first="asc" numeric={false} />
      <th scope="col">Type</th>
      {extra?.head}
      {columns.map(({ name, label: title, tip }) => UNSORTED.has(name)
        ? <th key={name} scope="col" className={name === "spark" ? "" : "num"}>{tip ? <Hint title={title} tip={tip}>{title}</Hint> : title}</th>
        : <SortHeader key={name} label={title} name={name} tip={tip} sort={sort} onSort={onSort} />)}
    </tr></thead>
    <tbody>{items.map((item) => <Row key={item.id} item={item} href={href(item)} extra={extra?.cell(item)} tracked={tracked} sold={sold} />)}</tbody>
  </table>;
}

function Row({ item, href, extra, tracked, sold }: { item: ItemWithPrice; href: string; extra: ReactNode; tracked: boolean; sold: boolean }) {
  const { stats, sales, latestPrice } = item;
  const soldPerDay = stats?.movedPerDay ?? sales?.soldPerDay;
  const quantity = latestPrice?.totalQuantity;
  const usual = stats?.typical ?? (item.marketType === "realm" && !FOREVER ? item.regionLatestPrice?.medianPrice : null);
  const deviation = item.marketType === "realm" ? latestPrice && usual ? latestPrice.minPrice / usual - 1 : null : stats?.deviation;
  return <tr>
    <td className="px-1"><WatchButton itemId={item.id} name={item.name} /></td>
    <td className="max-w-80 min-w-56"><ItemLink item={item} href={href} /></td>
    <td className="max-w-44 truncate text-muted">{typeName(item)}</td>
    {extra}
    <td className="num font-medium">{latestPrice ? <Money value={latestPrice.minPrice} /> : <span className="font-normal text-muted">Not listed</span>}</td>
    <td className="num text-muted"><Money value={usual} /></td>
    <td className="num"><Change value={deviation} /></td>
    {tracked && <><td className="num"><Change value={stats?.change1d} /></td>
    <td className="num"><Change value={stats?.change7d} /></td>
    <td className="num"><Change value={stats?.change30d} /></td>
    <td className="num"><Change value={stats?.change90d} /></td>
    <td>{stats && <Sparkline values={stats.spark} width={88} />}</td></>}
    <td className="num">{quantity == null ? <span className="text-muted">–</span> : whole(quantity)}</td>
    {tracked && <td className="num"><Change value={stats?.supplyChange} neutral /></td>}
    {sold && <><td className="num">{soldPerDay == null ? <span className="text-muted">–</span> : soldText(soldPerDay)}</td>
    <td className="num">{sales?.sellRate == null ? <span className="text-muted">–</span> : sellRateText(sales.sellRate)}</td></>}
    {tracked && <td className="num">{stats?.turnover == null ? <span className="text-muted">–</span> : <>{compactGold(stats.turnover)}<span className="text-(--gold)">g</span></>}</td>}
  </tr>;
}
