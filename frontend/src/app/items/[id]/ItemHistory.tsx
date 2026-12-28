"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Hint from "@/components/Hint";
import { Notice } from "@/components/Panel";
import { type Item } from "@/lib/api";
import TimeRangeTabs from "@/app/TimeRangeTabs";
import HistoryLineChart from "@/app/HistoryLineChart";
import HistoryRecords, { type HistoryColumn } from "@/app/HistoryRecords";
import HistoryLink from "@/app/HistoryLink";
import { formatHistoryTime, HISTORY_RANGES, isDailyHistoryRange, type HistoryRange } from "@/lib/time-ranges";
import { updateHistoryQuery, useHistoryRange } from "@/lib/history-view";
import { hasRealmHistory, useItemDetail } from "@/features/item-detail";
import { FOREVER, marketRegion } from "@/lib/game";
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
const money = (value: string | number | boolean) => formatPrice(Number(value));

export default function ItemHistory({ item }: { item: Item }) {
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
  const daily = !currentOnly && isDailyHistoryRange(range);
  const selectedMeasure = measures[measure];
  const latestValue = latest?.[selectedMeasure.key] ?? null;
  const firstValue = first?.[selectedMeasure.key] ?? null;
  const change = prices.length > 1 && latestValue !== null && firstValue !== null ? latestValue - firstValue : null;
  const percent = change !== null && firstValue !== null && firstValue > 0 ? change / firstValue * 100 : null;
  const chartData = prices.map((point) => ({ time: point.time, min_price: point.min_price,
    avg_price: point.avg_price, median_price: point.median_price, quantity: point.total_quantity,
    value: point.min_price === null || point.total_quantity === null ? null : point.min_price * point.total_quantity }));
  const selectedSeries = compare ? [measures.lowest, measures.average, ...(!daily && prices.some((point) => point.median_price !== null) ? [measures.median] : [])] : [selectedMeasure];
  const columns: HistoryColumn[] = [
    { key: "min_price", label: daily ? "Daily low" : "Lowest", csvLabel: "lowest_copper", format: money },
    ...(dailyOnly ? [] : [{ key: "avg_price", label: "Weighted average", csvLabel: "weighted_average_copper", format: money }]),
    ...(!daily ? [{ key: "median_price", label: "Median", csvLabel: "median_copper", format: money }] : []),
    ...(dailyOnly ? [] : [{ key: "max_price", label: daily ? "Daily high" : "Highest", csvLabel: "highest_copper", format: money }]),
    { key: "total_quantity", label: daily ? "Average listed" : "Listed", csvLabel: daily ? "average_units_available" : "units_available" },
    ...(daily && !dailyOnly ? [
      { key: "sample_count", label: "Samples", csvLabel: "sample_count" },
      { key: "average_is_exact", label: "Average precision", csvLabel: "average_is_exact", format: (value: string | number | boolean) => value ? "Exact" : "Approximate" },
    ] : []),
  ];

  function setMeasure(value: string) {
    updateHistoryQuery({ measure: value === "lowest" ? null : value,
      ...(realmHistory && detail.connectedRealmId !== null ? { realm: String(detail.connectedRealmId) } : {}) });
  }

  const chart = compare ? "Listing prices" : selectedMeasure.label;
  return <section className="panel flex min-w-0 flex-1 flex-col" aria-label="Price history">
    <div className="panel-head">
      <h2 className="mr-auto"><Hint title="Price history" tip={`Listings, not sales. Hours without data stay empty. ${daily ? "Dates are UTC." : `Times are ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`}${dailyOnly && !FOREVER ? " The usual lowest price across all realms." : ""}${realmHistory ? " All versions of the item are combined." : ""}`}>Price history</Hint> · {scope}</h2>
      {latest && !dailyOnly && <select aria-label="Price measure" value={compare ? "compare" : measure} onChange={(event) => setMeasure(event.target.value)} className="control h-7 px-2 text-xs">
        <option value="lowest">Lowest listing</option><option value="average">Weighted average</option>
        <option value="median">Median listing</option><option value="compare">Compare all</option>
      </select>}
      <TimeRangeTabs value={range} onChange={setRange} ranges={dailyOnly ? DAILY_RANGES : undefined} />
    </div>
    {detail.status === "selection-required" ? <Notice>Pick a realm at the top to see its price history.</Notice>
      : detail.status === "error" ? <div className={styles.empty} role="alert"><p>Price history did not load.</p><button type="button" className="button" onClick={detail.retry}>Retry history</button></div>
      : detail.status === "loading" ? <div className="grid min-h-[34rem] place-items-center text-muted" role="status">Loading price history…</div>
      : <div className="flex flex-1 flex-col p-3">
        {detail.status === "refresh-error" && <div className="mb-3 flex flex-wrap items-center gap-3" role="alert">
          <p className="text-negative">History did not refresh. Showing previously loaded history.</p>
          <button type="button" className="button" onClick={detail.retry}>Retry history</button>
        </div>}
        {latest && <dl className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]" role="region" aria-label="History summary">
          <Figure label={currentOnly ? "Now" : daily ? "Last day" : "Latest"}>{latestValue === null ? "No listings" : formatPrice(latestValue)}</Figure>
          {change !== null && firstValue !== null && <>
            <Figure label={`Since ${formatHistoryTime(first!.time, range)}`}>{formatPrice(firstValue)}</Figure>
            <Figure label="Change">{change > 0 ? "+" : ""}{formatPrice(change)}{percent !== null && ` (${percent > 0 ? "+" : ""}${percent.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%)`}</Figure>
          </>}
          <Figure label={daily ? "Average listed" : "Listed"}>{latest.total_quantity?.toLocaleString("en-GB") ?? "Unknown"}</Figure>
        </dl>}
        {prices.length > 1 && !currentOnly ? <>
          {measure === "median" && !compare && prices.every((point) => point.median_price === null)
            ? <p className={styles.empty}>There are no median prices for this range. Pick another measure.</p>
            : <HistoryLineChart fill key={`${range}:${measure}`} range={range} data={chartData} series={selectedSeries} formatValue={formatPrice} title={chart} pinSpikes />}
          <div className="mt-3 grid flex-1 gap-x-4 gap-y-3 border-t border-border pt-3 *:min-w-0 md:grid-cols-2">
            <HistoryLineChart fill range={range} data={chartData} series={[{ key: "quantity", label: daily ? "Average units listed" : "Units listed", color: "var(--chart-secondary)", type: "bar" }]}
              formatValue={(value) => Math.round(value).toLocaleString("en-GB")} title="Supply" compact />
            <HistoryLineChart fill range={range} data={chartData} series={[{ key: "value", label: "Units listed at the lowest price", color: "var(--accent)" }]}
              formatValue={(value) => `${compactGold(value)}g`} title="Listed value" compact />
          </div>
        </> : <div className={styles.empty}><h3>No price history to chart yet</h3><p>{dailyOnly ? "Daily prices show up here after two days. This item’s current listings are under Buyout listings." : currentOnly ? "Only the current price is known in this range. Try another range." : "This range has too few prices. Try a longer one."}</p></div>}
        <div className="mt-3 flex flex-wrap items-start gap-x-5 border-t border-border pt-2 text-[13px]">
          <HistoryRecords key={`${item.id}:${range}:${detail.connectedRealmId}`} rows={prices.map((point) => ({ ...point }))}
            columns={columns} range={range} filename={`copper-item-${item.id}-${realmHistory ? detail.connectedRealmId : marketRegion()}-${range}`}
            context={{ item_id: item.id, region: marketRegion(), market: realmHistory ? "realm" : "commodity", connected_realm_id: detail.connectedRealmId ?? "", resolution: currentOnly ? "current" : daily ? "daily" : "hourly" }} />
          <HistoryLink connectedRealmId={FOREVER ? realm.selectedId : detail.connectedRealmId} />
        </div>
      </div>}
  </section>;
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex gap-1.5"><dt className="text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>;
}
