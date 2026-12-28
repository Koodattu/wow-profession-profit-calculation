import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { BASE_PATH, storageKey } from "@/lib/game";
import { formatPrice } from "@/lib/money";
import type { useWatchlistPrices } from "./watchlist-prices";

const ENABLED_KEY = storageKey("alerts-v1");
/** Prices already announced. One is announced again only after it left its target. */
const SENT_KEY = storageKey("alerts-sent-v1");

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}
function enabled(): boolean {
  try { return "Notification" in window && Notification.permission === "granted" && localStorage.getItem(ENABLED_KEY) === "on"; }
  catch { return false; }
}
function store(on: boolean) {
  try { if (on) localStorage.setItem(ENABLED_KEY, "on"); else localStorage.removeItem(ENABLED_KEY); } catch { /* Without storage there is nothing to remember. */ }
  for (const listener of listeners) listener();
}

export const alerts = {
  /** Asks the browser, and shows a first notification so the visitor sees that they arrive. */
  async turnOn(): Promise<"on" | "blocked" | "unsupported"> {
    if (!("Notification" in window)) return "unsupported";
    if (await Notification.requestPermission() !== "granted") return "blocked";
    // Phones allow notifications only from an installed app.
    try { new Notification("Price alerts are on", { icon: `${BASE_PATH}/icon.svg` }); }
    catch { return "unsupported"; }
    store(true);
    return "on";
  },
  turnOff: () => store(false),
};

export const useAlertsOn = () => useSyncExternalStore(subscribe, enabled, () => false);

/** Announces watched prices as they are reached, for as long as the site is open in a tab. */
export function useWatchAlerts({ rows, data }: Pick<ReturnType<typeof useWatchlistPrices>, "rows" | "data">) {
  const router = useRouter();
  const on = useAlertsOn();
  const reached = rows.filter((row) => row.reached);
  const state = reached.map((row) => `${row.key}=${row.reached}`).join("\n");
  useEffect(() => {
    if (!on || !data) return;
    let sent: string[] = [];
    try { sent = (localStorage.getItem(SENT_KEY) ?? "").split("\n"); localStorage.setItem(SENT_KEY, state); } catch { /* Announced again next time. */ }
    for (const row of reached) {
      if (sent.includes(`${row.key}=${row.reached}`)) continue;
      const note = new Notification(row.item.name, { body: `${row.reached === "buy" ? "Down to" : "Up to"} ${formatPrice(row.item.latestPrice!.minPrice)}`, tag: `copper-${row.key}`, icon: `${BASE_PATH}/icon.svg` });
      note.onclick = () => { window.focus(); router.push("/watchlist"); };
    }
    // Only a change of what is reached matters, not every new list of prices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, state, data === null]);
}
