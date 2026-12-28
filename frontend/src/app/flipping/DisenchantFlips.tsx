"use client";

import { useState, type ReactNode } from "react";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import { fetchDisenchantFlips } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useFlipFilters } from "./flip-query";
import FlipFilters, { NoFlips } from "./FlipFilters";
import { FlipsPage, percent, whole } from "./FlipsPage";

/** Forever gear that is listed for less than the dust, essences and shards it turns into. */
export default function DisenchantFlips({ head, from }: { head: ReactNode; from: string }) {
  const { filters, key } = useFlipFilters();
  const flips = useApi(`disenchant:${key}`, () => fetchDisenchantFlips(filters));
  const [sort, setSort] = useState<SortState>({ key: "total", direction: "desc" });
  const { data } = flips;
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  return <FlipsPage head={<>{head}<FlipFilters choices={data?.choices} /></>}>
    {flips.failed ? <Notice alert retry={flips.retry}>Flips did not load.</Notice> : !data ? <Notice>Looking for flips…</Notice>
      : data.rows.length === 0 ? <NoFlips>Nothing is listed for less than its materials right now.</NoFlips>
      : <div className={`scroll-area ${flips.loading ? "opacity-60" : ""}`} role="region" aria-label="Gear worth disenchanting" tabIndex={0}>
        <table className="grid-table sticky-head min-w-[720px]">
          <thead><tr>
            <SortHeader label="Item" className="name-column" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
            {header("Buy at", "buyPrice", "Cheapest listing now.")}
            {header("Disenchants for", "value", "Average worth of the materials after the 5% auction cut. Blizzard publishes no chances, so these are the ones of Classic. A single item can give much less.")}
            {header("Profit", "profit", "On the cheapest one.")}
            {header("Return", "roi", "Profit against the gold you put in.")}
            {header("Units", "units", "Listed cheaply enough to make a profit, also at other prices.")}
            {header("Total profit", "total", "On all of those units together.")}
          </tr></thead>
          <tbody>{sortRows(data.rows, sort, (row, key) => key === "name" ? row.item.name : row[key as "profit"]).map((row) => <tr key={row.item.id}>
            <td className="item-cell"><ItemLink item={row.item} href={`/items/${row.item.id}${from}`} /></td>
            <td className="num font-medium"><Money value={row.buyPrice} /></td><td className="num"><Money value={row.value} /></td>
            <td className="num"><Money value={row.profit} signed /></td><td className="num">{percent(row.roi)}</td>
            <td className="num">{whole(row.units)}</td><td className="num font-medium"><Money value={row.total} signed /></td>
          </tr>)}</tbody>
        </table>
      </div>}
  </FlipsPage>;
}
