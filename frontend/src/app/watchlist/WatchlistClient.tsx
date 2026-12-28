"use client";

import Link from "next/link";
import { useState } from "react";
import Hint from "@/components/Hint";
import ItemTable from "@/components/ItemTable";
import { Notice } from "@/components/Panel";
import TransferButton from "@/components/TransferButton";
import { sortRows, type SortState } from "@/components/SortHeader";
import { alerts, useAlertsOn } from "@/features/watch-alerts";
import { useWatchlistPrices } from "@/features/watchlist-prices";
import type { ItemStats, ItemWithPrice } from "@/lib/api";
import { copperToGold, goldToCopper } from "@/lib/market-filters";
import { watchKey, watchlist } from "@/lib/watchlist";

const STAT: Record<string, keyof ItemStats> = {
  usual: "deviation", day: "change1d", week: "change7d", month: "change30d", quarter: "change90d", supply: "supplyChange", sold: "movedPerDay", turnover: "turnover",
};

export default function WatchlistClient() {
  const { ready, watched, rows, failed, retry, loading, data } = useWatchlistPrices();
  const [sort, setSort] = useState<SortState>({ key: "turnover", direction: "desc" });
  const targets = new Map(rows.map((row) => [row.key, row]));
  const items = sortRows(rows.map((row) => row.item), sort, (item: ItemWithPrice, key) => key === "name" ? item.name
    : key === "price" ? item.latestPrice?.minPrice : key === "quantity" ? item.latestPrice?.totalQuantity : key === "sellrate" ? item.sales?.sellRate : item.stats?.[STAT[key]] as number | null | undefined);
  const reached = rows.filter((row) => row.reached).length;
  return <div className="panel fill-page fit-page">
    <div className="panel-head">
      <h1 className="font-title text-lg leading-none">Watchlist</h1>
      {rows.length > 0 && <p className="ml-auto text-xs text-muted" role="status">{rows.length} {rows.length === 1 ? "item" : "items"}{reached > 0 && <span className="text-positive">, {reached} at your price</span>}</p>}
      {rows.length > 0 && <Alerts />}
      {ready && <span className={rows.length > 0 ? undefined : "ml-auto"}><TransferButton /></span>}
    </div>
    {!ready ? null
      : watched.length === 0 ? <Notice><p>Star items in the market to follow them here. Set a price to buy or sell at, and the menu shows when it is reached.</p><Link href="/items" className="button mt-3">Find items</Link></Notice>
      : failed ? <Notice alert retry={retry}>Prices did not load. Your list is kept.</Notice>
      : !data ? <Notice>Loading prices…</Notice>
      : <div className={`scroll-area ${loading ? "opacity-60" : ""}`} role="region" aria-label="Watched items" tabIndex={0}>
        <ItemTable items={items} sort={sort} onSort={setSort} label="Watched items" href={(item) => `/items/${item.id}?from=%2Fwatchlist${item.pet ? `&pet=${encodeURIComponent(item.pet)}` : ""}`}
          extra={{
            head: <>
              <th scope="col" className="num"><Hint title="Buy below" tip="You get a mark in the menu when the price is this low.">Buy below</Hint></th>
              <th scope="col" className="num"><Hint title="Sell above" tip="You get a mark in the menu when the price is this high.">Sell above</Hint></th>
            </>,
            cell: (item) => {
              const key = watchKey({ itemId: item.id, pet: item.pet });
              const row = targets.get(key);
              const { target = null, sellAt = null } = row?.entry ?? {};
              return <>
                <td className={`num ${row?.reached === "buy" ? "bg-positive/15" : ""}`}>{row?.reached === "buy" && <Reached />}
                  <Target key={target} label={`Buy ${item.name} below, in gold`} price={target} onSave={(price) => watchlist.setPrices(key, { target: price })} /></td>
                <td className={`num ${row?.reached === "sell" ? "bg-positive/15" : ""}`}>{row?.reached === "sell" && <Reached />}
                  <Target key={sellAt} label={`Sell ${item.name} above, in gold`} price={sellAt} onSave={(price) => watchlist.setPrices(key, { sellAt: price ?? undefined })} /></td>
              </>;
            },
          }} />
      </div>}
  </div>;
}

const Reached = () => <span className="mr-2 text-xs text-positive">Reached</span>;

const ALERT_PROBLEMS = { blocked: "Your browser blocks notifications from this site. Allow them in its site settings.", unsupported: "This browser cannot show price alerts." };

function Alerts() {
  const on = useAlertsOn();
  const [problem, setProblem] = useState<keyof typeof ALERT_PROBLEMS | null>(null);
  async function turnOn() {
    const result = await alerts.turnOn();
    setProblem(result === "on" ? null : result);
  }
  return <>
    <button type="button" className="button min-h-7 pointer-coarse:min-h-11" aria-pressed={on} onClick={() => on ? alerts.turnOff() : void turnOn()}>{on ? "Alerts on" : "Turn on alerts"}</button>
    <span className="text-xs text-muted"><Hint title="Price alerts" tip="Your browser tells you when a price is reached. Copper has to stay open in a tab.">How?</Hint></span>
    {problem && <p role="alert" className="w-full text-xs text-negative">{ALERT_PROBLEMS[problem]}</p>}
  </>;
}

function Target({ label, price, onSave }: { label: string; price: number | null; onSave(price: number | null): void }) {
  const [value, setValue] = useState(copperToGold(price === null ? null : String(price)));
  const [invalid, setInvalid] = useState(false);
  function save() {
    try {
      const copper = goldToCopper(value.replace(",", "."));
      setInvalid(false);
      if (Number(copper) !== (price ?? 0)) onSave(Number(copper) || null);
    } catch { setInvalid(true); }
  }
  return <span className="inline-flex items-center gap-1">
    <input aria-label={label} aria-invalid={invalid} inputMode="decimal" maxLength={14} placeholder="–" value={value} onChange={(event) => setValue(event.target.value)} onBlur={save}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} className={`control h-6 w-20 px-1.5 text-right pointer-coarse:h-11 ${invalid ? "border-negative" : ""}`} />
    <span className="text-(--gold)">g</span>
  </span>;
}
