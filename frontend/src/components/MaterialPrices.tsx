"use client";

import WowheadLink from "@/app/WowheadLink";
import { changeText } from "@/components/Change";
import ItemIcon from "@/components/ItemIcon";
import { Rank } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import Panel from "@/components/Panel";
import Sparkline, { condense, hasShape, usualRange } from "@/components/Sparkline";
import { fetchItemPrices, type ReagentCost } from "@/lib/api";
import { marketRegion } from "@/lib/game";
import { getItemQualityClass } from "@/lib/item-quality";
import { formatPrice } from "@/lib/money";
import type { HistoryRange } from "@/lib/time-ranges";
import { useApi } from "@/lib/use-api";

const PERIODS: Record<HistoryRange, string> = { "24h": "Last 24 hours", "7d": "Last 7 days", "14d": "Last 14 days", "30d": "Last 30 days", "6m": "Last 6 months", "1y": "Last year", all: "All time" };

/** How each material's price moved over the range of the chart above, to see which one drives the cost. */
export default function MaterialPrices({ reagents, range, realmId, itemLinkQuery }: { reagents: ReagentCost[]; range: HistoryRange; realmId: number | null; itemLinkQuery: string }) {
  return <Panel title="Material prices" actions={<span className="text-xs text-muted">{PERIODS[range]}</span>}>
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-x-6 gap-y-4 p-3">
      {reagents.map((reagent) => <Material key={reagent.slotIndex} reagent={reagent} range={range} realmId={realmId} itemLinkQuery={itemLinkQuery} />)}
    </ul>
  </Panel>;
}

function Material({ reagent, range, realmId, itemLinkQuery }: { reagent: ReagentCost; range: HistoryRange; realmId: number | null; itemLinkQuery: string }) {
  const key = reagent.fromVendor || realmId === null ? null : `${marketRegion()}:${realmId}:${reagent.itemId}:${range}`;
  const { data, loading, failed } = useApi(key, () => fetchItemPrices(reagent.itemId, "eu", range, { connectedRealmId: realmId! }));
  const prices = loading || failed || !data ? [] : data.toSorted((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime()).map((point) => point.min_price);
  const known = prices.filter((price) => price !== null);
  const usual = hasShape(prices) ? usualRange(prices) : null;
  return <li className="link-row -m-1.5 min-w-0 max-w-2xl rounded p-1.5">
    <div className="flex items-center gap-2 text-[13px]"><ItemIcon icon={reagent.icon} quality={reagent.itemQuality} size={20} />
      <WowheadLink href={`/items/${reagent.itemId}?${itemLinkQuery}`} about={["item", reagent.itemId]} className={`row-link min-w-0 ${getItemQualityClass(reagent.itemQuality)}`}><ItemName>{reagent.itemName}</ItemName></WowheadLink><Rank value={reagent.qualityRank} /></div>
    <p className="mt-1 flex items-baseline gap-2"><strong className="font-semibold"><Money value={reagent.unitPrice} /></strong>
      <span className="text-xs text-muted">{reagent.fromVendor ? "Vendor" : known.length > 1 && changeText(known.at(-1)! / known[0] - 1)}</span></p>
    {!reagent.fromVendor && (usual
      ? <><div className="my-1"><Sparkline values={condense(prices, 60)} width={240} height={52} stretch /></div>
        <p className="text-xs text-muted">{usual.low === usual.high ? `Steady at ${formatPrice(usual.low)}` : `Usually ${formatPrice(usual.low)} to ${formatPrice(usual.high)}`}</p></>
      : <p className="grid h-[76px] content-center text-xs text-muted">{loading ? "Loading…" : failed ? "Prices did not load." : "Too few prices for a chart."}</p>)}
  </li>;
}
