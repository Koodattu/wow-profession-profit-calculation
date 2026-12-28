"use client";

import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import { fetchMarketSummary } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { compactGold } from "@/lib/money";
import { nextReset } from "@/lib/server-time";
import { useApi } from "@/lib/use-api";
import { useNow } from "@/lib/use-now";

const REFRESH_MS = 5 * 60_000;
const LATE_MINUTES = 100;

export function untilText(milliseconds: number): string {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000));
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  return days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

const localTime = (time: number, weekday = false) => new Date(time).toLocaleString("en-GB", { weekday: weekday ? "long" : undefined, hour: "2-digit", minute: "2-digit" });

/** Facts every page needs: how old prices are, when the week resets, what a token costs. */
export default function MarketStatus() {
  const now = useNow();
  const { data } = useApi(now === null ? null : String(Math.floor(now / REFRESH_MS)), fetchMarketSummary);
  if (now === null) return null;
  const observed = data?.commodityObservedAt ? Date.parse(data.commodityObservedAt) : null;
  const age = observed === null ? null : Math.max(0, Math.floor((now - observed) / 60_000));
  const reset = nextReset(new Date(now)).getTime();
  const late = age !== null && age > LATE_MINUTES;
  return <>
  {observed !== null && age !== null && <span className="flex-none text-xs whitespace-nowrap text-muted max-sm:order-2 2xl:hidden"><Hint underline={false} title={`Prices from ${localTime(observed)}`} tip={<>
    New prices arrive once an hour.
    {data?.tokenPrice != null && <span className="block">WoW Token: {compactGold(data.tokenPrice)}g</span>}
    {!FOREVER && <span className="block">Weekly reset in {untilText(reset - now)}</span>}
  </>}>
    <span className="flex min-h-8 items-center gap-1 pointer-coarse:min-h-11"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.4" /><path d="M8 4.4V8l2.4 1.6" /></svg>
      <span className="sr-only">Prices are </span><span className={late ? "text-negative" : ""}>{untilText(age * 60_000)}</span><span className="sr-only"> old</span></span>
  </Hint></span>}
  <div className="hidden items-center gap-4 whitespace-nowrap text-xs text-muted 2xl:flex">
    {data?.tokenPrice != null && <Hint underline={false} title="WoW Token" tip="Current price in Europe.">
      <span className="flex items-center gap-1.5"><ItemIcon icon="wow_token01" quality={8} size={18} /><span className="text-foreground">{compactGold(data.tokenPrice)}<i className="not-italic text-(--gold)">g</i></span></span>
    </Hint>}
    {!FOREVER && <span className="max-[110rem]:hidden"><Hint underline={false} title="Weekly reset" tip={`${localTime(reset, true)} your time. Raids and vaults open again, and so do wallets.`}>
      Reset in <span className="text-foreground">{untilText(reset - now)}</span>
    </Hint></span>}
    {observed !== null && age !== null && <Hint underline={false} title="Auction prices" tip={`Read at ${localTime(observed)}. New prices arrive once an hour.`}>
      Prices <span className={late ? "text-negative" : "text-foreground"}>{untilText(age * 60_000)} old</span>
    </Hint>}
  </div>
  </>;
}
