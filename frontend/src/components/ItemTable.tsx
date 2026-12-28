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
import Sparkline, { hasShape } from "./Sparkline";
import WatchButton from "./WatchButton";

const HIDDEN_TYPES = new Set(["Non-equippable", "NON_EQUIP"]);
const typeName = (item: ItemWithPrice) => [item.itemSubclass ?? item.itemClass, item.inventoryType].filter((value) => value && !HIDDEN_TYPES.has(value)).join(", ");

const whole = (value: number) => Math.round(value).toLocaleString("en-GB");
const usualPrice = ({ stats, marketType, regionLatestPrice }: ItemWithPrice) => stats?.typical ?? (marketType === "realm" && !FOREVER ? regionLatestPrice?.medianPrice : null);
function deviation(item: ItemWithPrice) {
  const usual = usualPrice(item);
  return item.marketType === "realm" ? item.latestPrice && usual ? item.latestPrice.minPrice / usual - 1 : null : item.stats?.deviation;
}

interface Column {
  name: string;
  label: string;
  tip?: string;
  unsorted?: boolean;
  /** Says something about a market too new for usual prices, and gives way to them. */
  early?: true;
  /** Missing on every row leaves the column out. */
  value(item: ItemWithPrice): number | null | undefined;
  show(value: number, item: ItemWithPrice): ReactNode;
}
const change = (value: number) => <Change value={value} />;
const CHANGE_TIP = FOREVER ? undefined : "Realm items show the change across all EU realms, not only yours.";
const COLUMNS: readonly Column[] = [
  { name: "price", label: "Price", tip: FOREVER ? "Cheapest listing now." : "Cheapest listing now. Commodities are EU-wide, other items are from your realm.", value: (item) => item.latestPrice?.minPrice, show: (value) => <Money value={value} /> },
  { name: "median", label: "Median", tip: "Half of the units listed cost this much or less.", unsorted: true, early: true, value: (item) => item.latestPrice?.medianPrice, show: (value) => <span className="text-muted"><Money value={value} /></span> },
  { name: "vendor", label: "Vendor pays", tip: "What a vendor pays for one. Green when the auction house sells it for less.", unsorted: true, value: (item) => FOREVER ? item.vendorSell : null,
    show: (value, { latestPrice }) => <span className={latestPrice && latestPrice.minPrice < value ? "font-semibold text-positive" : "text-muted"}><Money value={value} /></span> },
  { name: "typical", label: "Usual", tip: FOREVER ? "Median daily price of the last 14 days." : "Median daily price of the last 14 days. Realm items use the median across EU realms.", unsorted: true, value: usualPrice, show: (value) => <span className="text-muted"><Money value={value} /></span> },
  { name: "usual", label: "Vs usual", tip: "How far the price is from its usual level.", value: deviation, show: change },
  { name: "day", label: "Day", tip: CHANGE_TIP, value: ({ stats }) => stats?.change1d, show: change },
  { name: "week", label: "Week", tip: CHANGE_TIP, value: ({ stats }) => stats?.change7d, show: change },
  { name: "month", label: "Month", tip: CHANGE_TIP, value: ({ stats }) => stats?.change30d, show: change },
  { name: "quarter", label: "3 months", tip: CHANGE_TIP, value: ({ stats }) => stats?.change90d, show: change },
  { name: "spark", label: "30 days", unsorted: true, value: ({ stats }) => hasShape(stats?.spark) ? 1 : null, show: (_, { stats }) => <Sparkline values={stats!.spark} width={88} /> },
  { name: "quantity", label: "Listed", tip: "Units for sale now.", value: (item) => item.latestPrice?.totalQuantity, show: whole },
  { name: "auctions", label: "Auctions", unsorted: true, early: true, value: (item) => item.latestPrice?.numAuctions, show: whole },
  { name: "value", label: "Listed value", tip: "Units listed at the lowest price.", unsorted: true, early: true, value: ({ latestPrice }) => latestPrice?.totalQuantity && latestPrice.minPrice * latestPrice.totalQuantity, show: (value) => <Money value={value} compact /> },
  { name: "supply", label: "Supply", tip: "Units listed against the last 14 days.", value: ({ stats }) => stats?.supplyChange, show: (value) => <Change value={value} neutral /> },
  { name: "sold", label: "Sold a day", tip: SOLD_TIP, value: ({ stats, sales }) => stats?.movedPerDay ?? sales?.soldPerDay, show: soldText },
  { name: "sellrate", label: "Sell rate", tip: SELL_RATE_TIP, value: ({ sales }) => sales?.sellRate, show: sellRateText },
  { name: "turnover", label: "Gold a day", tip: "Units sold a day at the usual price.", value: ({ stats }) => stats?.turnover, show: (value) => <>{compactGold(value)}<span className="text-(--gold)">g</span></> },
];

/** Shared by Market and Watchlist: one item a line, every number in its own sortable column. */
export default function ItemTable({ items, sort, onSort, href, label, extra }: {
  items: ItemWithPrice[];
  sort: SortState;
  onSort(next: SortState): void;
  href(item: ItemWithPrice): string;
  label: string;
  extra?: { head: ReactNode; cell(item: ItemWithPrice): ReactNode };
}) {
  // A new game or a page of gear has little recorded history, and a column of dashes says nothing.
  const early = FOREVER && !items.some(({ stats }) => stats?.typical != null);
  // One listing of one piece each: the number of auctions would repeat the units.
  const repeated = items.every(({ latestPrice }) => !latestPrice || latestPrice.numAuctions === latestPrice.totalQuantity);
  const columns = COLUMNS.filter((column) => column.name === "price"
    || (early || !column.early) && !(repeated && column.name === "auctions") && items.some((item) => column.value(item) != null));
  return <table className="grid-table sticky-head" style={{ minWidth: columns.length > 6 ? 400 + columns.length * 70 : undefined }} aria-label={label}>
    <thead><tr>
      <th scope="col" className="w-8 px-1"><span className="sr-only">Watch</span></th>
      <SortHeader label="Item" name="name" sort={sort} onSort={onSort} first="asc" numeric={false} className="name-column" />
      <th scope="col" className="w-40 max-sm:hidden">Type</th>
      {extra?.head}
      {columns.map(({ name, label: title, tip, unsorted }) => unsorted
        ? <th key={name} scope="col" className={name === "spark" ? "" : "num"}>{tip ? <Hint title={title} tip={tip}>{title}</Hint> : title}</th>
        : <SortHeader key={name} label={title} name={name} tip={tip} sort={sort} onSort={onSort} />)}
    </tr></thead>
    <tbody>{items.map((item) => <tr key={item.pet ?? item.id}>
      <td className="px-1"><WatchButton itemId={item.id} pet={item.pet} name={item.name} /></td>
      <td className="item-cell"><ItemLink item={item} href={href(item)} /></td>
      <td className="max-w-44 truncate text-muted max-sm:hidden">{typeName(item)}</td>
      {extra?.cell(item)}
      {columns.map(({ name, value, show }) => {
        const known = value(item);
        return <td key={name} className={name === "spark" ? "" : `num ${name === "price" ? "font-medium" : ""}`}>
          {known != null ? show(known, item) : name === "spark" ? null : <span className="font-normal text-muted">{name === "price" ? "Not listed" : "–"}</span>}
        </td>;
      })}
    </tr>)}</tbody>
  </table>;
}
