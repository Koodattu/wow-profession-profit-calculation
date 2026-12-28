import type { ReactNode } from "react";
import Change from "@/components/Change";
import Hint from "@/components/Hint";
import Money from "@/components/Money";
import type { ItemInsights, Sales } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { hoursText, SELL_RATE_TIP, SELLS_IN_TIP, sellRateText, SOLD_TIP, soldText } from "@/lib/sales";

const whole = (value: number) => Math.round(value).toLocaleString("en-GB");
const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Takes a row of its own until the item's bar is wide enough for one line. */
const LAYOUT = "order-last col-span-full flex flex-wrap items-stretch gap-y-2 min-[106rem]:order-none min-[106rem]:col-auto";

/** Everything worth knowing about the price before opening a chart, in one line. */
export default function ItemFacts({ insights }: { insights: ItemInsights }) {
  const { stats, sales, reversion, vendorSell, vendorBuy } = insights;
  if (!stats) return sales ? <dl className={LAYOUT} aria-label="Price facts"><SalesFacts sales={sales} soldPerDay={sales.soldPerDay} /></dl> : null;
  const realm = stats.market === "realm";
  const below = (stats.deviation ?? 0) < 0;
  return <dl className={LAYOUT} aria-label="Price facts">
    <Fact label={realm && !FOREVER ? <Hint title="EU price" tip="Median of the cheapest listings on all EU realms.">EU price</Hint> : "Price now"} wide><span className="text-xl font-semibold"><Money value={stats.price} /></span></Fact>
    {stats.typical !== null && <Fact label={<Hint title="Usual price" tip="Median daily price of the last 14 days.">Usual</Hint>}><Money value={stats.typical} /> <Change value={stats.deviation} /></Fact>}
    {([["Day", stats.change1d], ["Week", stats.change7d], ["Month", stats.change30d], ["3 months", stats.change90d]] as const)
      .map(([label, change]) => change !== null && <Fact key={label} label={label}><Change value={change} /></Fact>)}
    {stats.low30 !== null && stats.high30 !== null && <Fact label="30-day range"><Range low={stats.low30} high={stats.high30} price={stats.price} /></Fact>}
    <Fact label="Listed">{whole(stats.quantity)}{stats.supplyChange !== null && <> <Change value={stats.supplyChange} neutral /></>}</Fact>
    <SalesFacts sales={sales} soldPerDay={stats.movedPerDay} />
    {stats.turnover !== null && <Fact label="Gold a day"><Money value={stats.turnover} compact /></Fact>}
    {vendorBuy !== null && <Fact label="Vendor sells for"><Money value={vendorBuy} /></Fact>}
    {vendorSell !== null && vendorSell > 0 && <Fact label="Vendor pays"><Money value={vendorSell} /></Fact>}
    {reversion && <Fact label={<Hint title={below ? "Below its usual price" : "Above its usual price"}
      tip={`${reversion.cases.toLocaleString("en-GB")} cases in the last four months where a commodity was this far from its usual price. On ordinary days: ${percent(reversion.normalRate)}.`}>
      {below ? "Resold at a profit within a week" : "Cheaper a week later"}</Hint>}><strong className={below ? "text-positive" : "text-negative"}>{percent(reversion.rate)}</strong></Fact>}
  </dl>;
}

function SalesFacts({ sales, soldPerDay }: { sales?: Sales | null; soldPerDay: number | null }) {
  return <>
    {soldPerDay !== null && <Fact label={<Hint title="Sold a day" tip={SOLD_TIP}>Sold a day</Hint>}>{soldText(soldPerDay)}</Fact>}
    {sales?.sellRate != null && <Fact label={<Hint title="Sell rate" tip={SELL_RATE_TIP}>Sell rate</Hint>}>{sellRateText(sales.sellRate)}</Fact>}
    {sales?.hours != null && <Fact label={<Hint title="Sells in" tip={SELLS_IN_TIP}>Sells in</Hint>}>{hoursText(sales.hours)}</Fact>}
  </>;
}

function Fact({ label, children, wide = false }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  return <div className={`flex flex-col justify-between gap-0.5 border-l border-border px-3 first:border-l-0 first:pl-0 ${wide ? "pr-5" : ""}`}><dt className="text-xs text-muted">{label}</dt><dd className="whitespace-nowrap">{children}</dd></div>;
}

function Range({ low, high, price }: { low: number; high: number; price: number }) {
  const place = high > low ? Math.min(1, Math.max(0, (price - low) / (high - low))) : 0.5;
  return <span className="flex items-center gap-2 text-[13px]"><Money value={low} />
    <span className="relative h-1.5 w-20 rounded-full bg-border" role="img" aria-label={`Now at ${percent(place)} of the range`}><span className="absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-accent" style={{ left: `${place * 100}%` }} /></span>
    <Money value={high} /></span>;
}
