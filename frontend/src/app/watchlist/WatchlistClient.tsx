"use client";

import Link from "next/link";
import { useState } from "react";
import Hint from "@/components/Hint";
import ItemTable from "@/components/ItemTable";
import { Notice } from "@/components/Panel";
import { sortRows, type SortState } from "@/components/SortHeader";
import { useWatchlistPrices } from "@/features/watchlist-prices";
import type { ItemStats, ItemWithPrice } from "@/lib/api";
import { copperToGold, goldToCopper } from "@/lib/market-filters";
import { watchlist } from "@/lib/watchlist";

const STAT: Record<string, keyof ItemStats> = {
  usual: "deviation", day: "change1d", week: "change7d", month: "change30d", quarter: "change90d", supply: "supplyChange", sold: "movedPerDay", turnover: "turnover",
};

export default function WatchlistClient() {
  const { ready, watched, rows, failed, retry, loading, data } = useWatchlistPrices();
  const [sort, setSort] = useState<SortState>({ key: "turnover", direction: "desc" });
  const targets = new Map(rows.map(({ entry, reached, item }) => [item.id, { target: entry.target, reached }]));
  const items = sortRows(rows.map((row) => row.item), sort, (item: ItemWithPrice, key) => key === "name" ? item.name
    : key === "price" ? item.latestPrice?.minPrice : key === "quantity" ? item.latestPrice?.totalQuantity : key === "sellrate" ? item.sales?.sellRate : item.stats?.[STAT[key]] as number | null | undefined);
  const reached = rows.filter((row) => row.reached).length;
  return <div className="panel fill-page fit-page">
    <div className="panel-head">
      <h1 className="font-title text-lg leading-none">Watchlist</h1>
      {rows.length > 0 && <p className="ml-auto text-xs text-muted" role="status">{rows.length} {rows.length === 1 ? "item" : "items"}{reached > 0 && <span className="text-positive">, {reached} at your price</span>}</p>}
    </div>
    {!ready ? null
      : watched.length === 0 ? <Notice><p>Star items in the market to follow them here. Set a target price and the menu shows when it is reached.</p><Link href="/items" className="button mt-3">Find items</Link></Notice>
      : failed ? <Notice alert retry={retry}>Prices did not load. Your list is kept.</Notice>
      : !data ? <Notice>Loading prices…</Notice>
      : <div className={`scroll-area ${loading ? "opacity-60" : ""}`} role="region" aria-label="Watched items" tabIndex={0}>
        <ItemTable items={items} sort={sort} onSort={setSort} label="Watched items" href={(item) => `/items/${item.id}?from=%2Fwatchlist`}
          extra={{
            head: <th scope="col" className="num"><Hint title="Buy below" tip="You get a mark in the menu when the price is this low.">Buy below</Hint></th>,
            cell: (item) => {
              const entry = targets.get(item.id);
              return <td className={`num ${entry?.reached ? "bg-positive/15" : ""}`}>
                {entry?.reached && <span className="mr-2 text-xs text-positive">Reached</span>}
                <Target key={entry?.target} itemId={item.id} name={item.name} target={entry?.target ?? null} />
              </td>;
            },
          }} />
      </div>}
  </div>;
}

function Target({ itemId, name, target }: { itemId: number; name: string; target: number | null }) {
  const [value, setValue] = useState(copperToGold(target === null ? null : String(target)));
  const [invalid, setInvalid] = useState(false);
  function save() {
    try {
      const copper = goldToCopper(value.replace(",", "."));
      setInvalid(false);
      if (Number(copper) !== (target ?? 0)) watchlist.setTarget(itemId, Number(copper) || null);
    } catch { setInvalid(true); }
  }
  return <span className="inline-flex items-center gap-1">
    <input aria-label={`Buy ${name} below, in gold`} aria-invalid={invalid} inputMode="decimal" maxLength={14} placeholder="–" value={value} onChange={(event) => setValue(event.target.value)} onBlur={save}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} className={`control h-6 w-20 px-1.5 text-right pointer-coarse:h-11 ${invalid ? "border-negative" : ""}`} />
    <span className="text-(--gold)">g</span>
  </span>;
}
