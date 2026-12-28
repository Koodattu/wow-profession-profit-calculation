import type { ReactNode } from "react";
import type { ItemInsights, Sales } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { hourText, WEEKDAY_NAMES } from "@/lib/server-time";
import { hoursText, SELL_RATE_TIP, SELLS_IN_TIP, sellRateText, SOLD_TIP, soldText } from "@/lib/sales";
import Change from "./Change";
import Hint from "./Hint";
import Money from "./Money";

const whole = (value: number) => Math.round(value).toLocaleString("en-GB");
const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Everything worth knowing about an item's price besides its chart, one fact to a row. */
export default function PriceFacts({ insights, own }: {
  insights: ItemInsights;
  /** What a realm item costs where the visitor plays. Its other figures cover all EU realms. */
  own?: { realm: string; price: number | null };
}) {
  const { stats, sales, reversion, vendorSell, vendorBuy, habits, disenchant } = insights;
  if (!stats) return sales ? <Facts><SalesFacts sales={sales} soldPerDay={sales.soldPerDay} /></Facts> : null;
  const realm = stats.market === "realm";
  const below = (stats.deviation ?? 0) < 0;
  const changes = ([["Day", stats.change1d], ["Week", stats.change7d], ["Month", stats.change30d], ["3 months", stats.change90d]] as const).filter(([, change]) => change !== null);
  return <>
  {own && <RealmPrice {...own} usual={stats.price} />}
  <Facts>
    <Fact label={realm && !FOREVER ? <Hint title="EU price" tip="Median of the cheapest listings on all EU realms.">EU price</Hint> : "Price now"}><span className={own ? "" : "text-xl font-semibold"}><Money value={stats.price} /></span></Fact>
    {stats.typical !== null && <Fact label={<Hint title="Usual price" tip="Median daily price of the last 14 days.">Usual</Hint>}><Money value={stats.typical} /> <Change value={stats.deviation} /></Fact>}
    {changes.length === 1 ? <Fact label={changes[0][0]}><Change value={changes[0][1]} /></Fact>
      : changes.length > 1 && <div className="my-1 grid auto-cols-fr grid-flow-col rounded border border-border py-1 text-center text-[13px]">
        {changes.map(([label, change]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd><Change value={change} /></dd></div>)}
      </div>}
    {stats.low30 !== null && stats.high30 !== null && <Fact label="30-day range"><Range low={stats.low30} high={stats.high30} price={stats.price} /></Fact>}
    <Fact label="Listed">{whole(stats.quantity)}{stats.supplyChange !== null && <> <Change value={stats.supplyChange} neutral /></>}</Fact>
    <SalesFacts sales={sales} soldPerDay={stats.movedPerDay} />
    {stats.turnover !== null && <Fact label="Gold a day"><Money value={stats.turnover} compact /></Fact>}
    {habits && (habits.weekday || habits.hour) && <Habits {...habits} />}
    {disenchant?.value != null && <Fact label={<Hint title="Disenchants for" tip={<>
      {disenchant.results.map(({ item, chance, quantity }) => <span key={item.id} className="block">{percentOf(chance)} {quantity === 1 ? "" : `${quantity} × `}{item.name}</span>)}
      <span className="block">Average after the 5% auction cut. Blizzard publishes no chances, so these are the ones of Classic.</span></>}>Disenchants for</Hint>}><Money value={disenchant.value} /></Fact>}
    {vendorBuy !== null && <Fact label="Vendor sells for"><Money value={vendorBuy} /></Fact>}
    {vendorSell !== null && vendorSell > 0 && <Fact label="Vendor pays"><Money value={vendorSell} /></Fact>}
    {reversion && <Fact label={<Hint title={below ? "Below its usual price" : "Above its usual price"}
      tip={`${reversion.cases.toLocaleString("en-GB")} cases in the last four months where a commodity was this far from its usual price. On ordinary days: ${percent(reversion.normalRate)}.`}>
      {below ? "Resold at a profit within a week" : "Cheaper a week later"}</Hint>}><strong className={below ? "text-positive" : "text-negative"}>{percent(reversion.rate)}</strong></Fact>}
  </Facts>
  </>;
}

const percentOf = (value: number) => `${(value * 100).toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`;

/** When it was cheap and dear week after week. */
function Habits({ hour, weekday }: NonNullable<ItemInsights["habits"]>) {
  const when = (key: "low" | "high") => [weekday && WEEKDAY_NAMES[weekday[key]], hour && hourText(hour[key])].filter(Boolean).join(", ");
  const tip = <>{weekday && <span className="block">{WEEKDAY_NAMES[weekday.high]} is usually {percent(weekday.gap)} dearer than {WEEKDAY_NAMES[weekday.low]}.</span>}
    {hour && <span className="block">{hourText(hour.high)} is usually {percent(hour.gap)} dearer than {hourText(hour.low)}, server time.</span>}</>;
  return <>
    <Fact label={<Hint title="Usually cheapest" tip={tip}>Usually cheapest</Hint>}>{when("low")}</Fact>
    <Fact label="Usually dearest">{when("high")}</Fact>
  </>;
}

/** What an item sold per realm costs where the visitor plays, above its figures for the whole region. */
export function RealmPrice({ realm, price, usual }: { realm: string; price: number | null; usual: number }) {
  return <>
    <Facts>
      <Fact label={realm}><span className="text-xl font-semibold">{price === null ? <span className="text-base font-normal text-muted">Not listed</span> : <Money value={price} />}</span></Fact>
      {price !== null && usual > 0 && <Fact label="Against the EU price"><Change value={price / usual - 1} /></Fact>}
    </Facts>
    <h2 className="-mb-2 border-t border-border pt-2 text-xs text-muted">All EU realms</h2>
  </>;
}

export const Facts = ({ children }: { children: ReactNode }) => <dl aria-label="Price facts">{children}</dl>;

export function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <div className="flex min-h-7 items-center justify-between gap-3"><dt className="text-[13px] text-muted">{label}</dt><dd className="text-right whitespace-nowrap">{children}</dd></div>;
}

function SalesFacts({ sales, soldPerDay }: { sales?: Sales | null; soldPerDay: number | null }) {
  return <>
    {soldPerDay !== null && <Fact label={<Hint title="Sold a day" tip={SOLD_TIP}>Sold a day</Hint>}>{soldText(soldPerDay)}</Fact>}
    {sales?.sellRate != null && <Fact label={<Hint title="Sell rate" tip={SELL_RATE_TIP}>Sell rate</Hint>}>{sellRateText(sales.sellRate)}</Fact>}
    {sales?.hours != null && <Fact label={<Hint title="Sells in" tip={SELLS_IN_TIP}>Sells in</Hint>}>{hoursText(sales.hours)}</Fact>}
  </>;
}

function Range({ low, high, price }: { low: number; high: number; price: number }) {
  const place = high > low ? Math.min(1, Math.max(0, (price - low) / (high - low))) : 0.5;
  return <span className="flex items-center gap-2 text-[13px]"><Money value={low} />
    <span className="relative h-1.5 w-20 rounded-full bg-border" role="img" aria-label={`Now at ${percent(place)} of the range`}><span className="absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-accent" style={{ left: `${place * 100}%` }} /></span>
    <Money value={high} /></span>;
}
