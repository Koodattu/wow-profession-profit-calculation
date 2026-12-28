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
  return <div className="hidden items-center gap-4 whitespace-nowrap text-xs text-muted 2xl:flex">
    {data?.tokenPrice != null && <Hint underline={false} title="WoW Token" tip="Current price in Europe.">
      <span className="flex items-center gap-1.5"><ItemIcon icon="wow_token01" quality={8} size={18} /><span className="text-foreground">{compactGold(data.tokenPrice)}<i className="not-italic text-(--gold)">g</i></span></span>
    </Hint>}
    {!FOREVER && <span className="max-[110rem]:hidden"><Hint underline={false} title="Weekly reset" tip={`${localTime(reset, true)} your time. Raids and vaults open again, and so do wallets.`}>
      Reset in <span className="text-foreground">{untilText(reset - now)}</span>
    </Hint></span>}
    {observed !== null && age !== null && <Hint underline={false} title="Auction prices" tip={`Read at ${localTime(observed)}. New prices arrive once an hour.`}>
      Prices <span className={age > LATE_MINUTES ? "text-negative" : "text-foreground"}>{untilText(age * 60_000)} old</span>
    </Hint>}
  </div>;
}
