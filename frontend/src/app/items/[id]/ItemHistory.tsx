"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Hint from "@/components/Hint";
import { Notice } from "@/components/Panel";
import { type Item } from "@/lib/api";
import TimeRangeTabs from "@/app/TimeRangeTabs";
import HistoryLineChart from "@/app/HistoryLineChart";
import HistoryLink from "@/app/HistoryLink";
import { formatHistoryTime, HISTORY_RANGES, isDailyHistoryRange, type HistoryRange } from "@/lib/time-ranges";
import { updateHistoryQuery, useHistoryRange } from "@/lib/history-view";
import { hasRealmHistory, useItemDetail } from "@/features/item-detail";
import { FOREVER } from "@/lib/game";
import { useSelectedRealm } from "@/lib/selected-realm";
import { compactGold, formatPrice } from "@/lib/money";
import styles from "./ItemMarket.module.css";

const measures = {
  lowest: { key: "min_price", label: "Lowest listing", color: "var(--accent)" },
  average: { key: "avg_price", label: "Weighted average", color: "var(--chart-secondary)", dash: "2 3" },
  median: { key: "median_price", label: "Median listing", color: "var(--foreground)", dash: "5 4" },
} as const;
type Measure = keyof typeof measures;
const DAILY_RANGES = HISTORY_RANGES.filter(({ value }) => isDailyHistoryRange(value));

/** The item's price over time, and for one that can be crafted what its materials cost at the time. */
export default function ItemHistory({ item, costs, costsFailed = false, onRetryCosts }: {
  item: Item; costs?: Array<{ time: string; cost: number }>; costsFailed?: boolean; onRetryCosts?(): void;
}) {
  const realmHistory = item.marketType === "realm";
  const { range: requestedRange, setRange } = useHistoryRange(realmHistory);
  /** Only a daily lowest price and supply are kept, over all realms. */
  const dailyOnly = realmHistory && !hasRealmHistory(item);
  const range: HistoryRange = dailyOnly && !isDailyHistoryRange(requestedRange) ? "6m" : requestedRange;
  const query = useSearchParams();
  const selected = query?.get("measure");
  const compare = selected === "compare" && !dailyOnly;
  const measure: Measure = dailyOnly ? "lowest" : selected === "average" || selected === "median" ? selected : "lowest";
  const detail = useItemDetail(item, range);
  const realm = useSelectedRealm();
  const scope = dailyOnly && !FOREVER ? "EU realms" : realmHistory || FOREVER ? realm.options.find((option) => option.id === (FOREVER ? realm.selectedId : detail.connectedRealmId))?.label ?? "Select a realm" : "EU commodities";
  const prices = [...detail.prices].sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  const latest = prices[0];
  const first = prices.at(-1);
  const currentOnly = latest?.resolution === "current";
  // The price facts already give the changes of the lowest price, against steadier prices than one hour. They know nothing of a single realm.
  const withChange = measure !== "lowest" || realmHistory && !dailyOnly && !FOREVER;
  const daily = !currentOnly && isDailyHistoryRange(range);
  const selectedMeasure = measures[measure];
  const latestValue = latest?.[selectedMeasure.key] ?? null;
  const firstValue = first?.[selectedMeasure.key] ?? null;
  const change = prices.length > 1 && latestValue !== null && firstValue !== null ? latestValue - firstValue : null;
  const percent = change !== null && firstValue !== null && firstValue > 0 ? change / firstValue * 100 : null;
  const costAt = new Map(costs?.map(({ time, cost }) => [new Date(time).getTime(), cost]));
  const withCosts = !compare && prices.some(({ time }) => costAt.has(new Date(time).getTime()));
  const chartData = prices.map((point) => ({ time: point.time, cost: costAt.get(new Date(point.time).getTime()) ?? null, min_price: point.min_price,
    avg_price: point.avg_price, median_price: point.median_price, quantity: point.total_quantity,
    value: point.min_price === null || point.total_quantity === null ? null : point.min_price * point.total_quantity }));
  const selectedSeries = compare ? [measures.lowest, measures.average, ...(!daily && prices.some((point) => point.median_price !== null) ? [measures.median] : [])] : [selectedMeasure];

  function setMeasure(value: string) {
    updateHistoryQuery({ measure: value === "lowest" ? null : value,
      ...(realmHistory && detail.connectedRealmId !== null ? { realm: String(detail.connectedRealmId) } : {}) });
  }

  const chart = compare ? "Listing prices" : selectedMeasure.label;
  return <section className="panel detail-chart" aria-label="Price history">
    <div className="panel-head">
      <h2 className="mr-auto"><Hint title="Price history" tip={`Listings, not sales. Hours without data stay empty. ${daily ? "Dates are UTC." : `Times are ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`}${dailyOnly && !FOREVER ? " The usual lowest price across all realms." : ""}${realmHistory ? " All versions of the item are combined." : ""}`}>Price history</Hint> · {scope}</h2>
      {latest && !dailyOnly && <select aria-label="Price measure" value={compare ? "compare" : measure} onChange={(event) => setMeasure(event.target.value)} className="control h-7 px-2 text-xs">
        <option value="lowest">Lowest listing</option><option value="average">Weighted average</option>
        <option value="median">Median listing</option><option value="compare">Compare all</option>
      </select>}
      {prices.length > 0 && <div className="text-[13px]"><HistoryLink connectedRealmId={FOREVER ? realm.selectedId : detail.connectedRealmId} /></div>}
      <TimeRangeTabs value={range} onChange={setRange} ranges={dailyOnly ? DAILY_RANGES : undefined} />
    </div>
    {detail.status === "selection-required" ? <Notice>Pick a realm at the top to see its price history.</Notice>
      : detail.status === "error" ? <div className={styles.empty} role="alert"><p>Price history did not load.</p><button type="button" className="button" onClick={detail.retry}>Retry history</button></div>
      : detail.status === "loading" ? <div className="grid min-h-105 place-items-center text-muted" role="status">Loading price history…</div>
      : <div className="flex flex-1 flex-col p-3">
        {detail.status === "refresh-error" && <div className="mb-3 flex flex-wrap items-center gap-3" role="alert">
          <p className="text-negative">History did not refresh. Showing previously loaded history.</p>
          <button type="button" className="button" onClick={detail.retry}>Retry history</button>
        </div>}
        {costsFailed && <div className="mb-3 flex flex-wrap items-center gap-3" role="alert">
          <p className="text-negative">The cost of materials did not load.</p>
          <button type="button" className="button" onClick={onRetryCosts}>Retry costs</button>
        </div>}
        {latest && <dl className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]" role="region" aria-label="History summary">
          <Figure label={currentOnly ? "Now" : daily ? "Last day" : "Latest"}>{latestValue === null ? "No listings" : formatPrice(latestValue)}</Figure>
          {withChange && change !== null && firstValue !== null && <>
            <Figure label={`Since ${formatHistoryTime(first!.time, range)}`}>{formatPrice(firstValue)}</Figure>
            <Figure label="Change">{change > 0 ? "+" : ""}{formatPrice(change)}{percent !== null && ` (${percent > 0 ? "+" : ""}${percent.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%)`}</Figure>
          </>}
          <Figure label={daily ? "Average listed" : "Listed"}>{latest.total_quantity?.toLocaleString("en-GB") ?? "Unknown"}</Figure>
        </dl>}
        {prices.length > 1 && !currentOnly ? measure === "median" && !compare && prices.every((point) => point.median_price === null)
          ? <p className={styles.empty}>There are no median prices for this range. Pick another measure.</p>
          : <HistoryLineChart key={`${range}:${measure}`} range={range} data={chartData} formatValue={formatPrice} title={chart} pinSpikes series={[...selectedSeries,
              ...(withCosts ? [{ key: "cost", label: "Materials for one", color: "var(--chart-secondary)", dash: "5 4" }] : []),
              { key: "quantity", label: daily ? "Average units listed" : "Units listed", color: "var(--muted)", type: "supply" },
              { key: "value", label: "Listed value", color: "var(--muted)", type: "tip", formatValue: (value) => `${compactGold(value)}g` }]} />
          : <div className={styles.empty}><h3>No price history to chart yet</h3><p>{dailyOnly ? "Daily prices show up here after two days. Current listings are on this page." : currentOnly ? "Only the current price is known in this range. Try another range." : "This range has too few prices. Try a longer one."}</p></div>}
      </div>}
  </section>;
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex gap-1.5"><dt className="text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>;
}
