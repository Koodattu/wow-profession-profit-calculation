import { fetchItemsById, type ItemWithPrice } from "@/lib/api";
import { useSelectedRealm } from "@/lib/selected-realm";
import { useApi } from "@/lib/use-api";
import { reachedTarget, useWatchlist } from "@/lib/watchlist";

/** Watched items joined with current prices, in the order they were added. */
export function useWatchlistPrices(enabled = true) {
  const { ready, items: watched } = useWatchlist();
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : undefined;
  const ids = watched.map((item) => item.itemId);
  const key = enabled && ready && ids.length > 0 && realm.status !== "loading" ? `${ids.join(",")}:${realmId ?? "eu"}` : null;
  const prices = useApi(key, () => fetchItemsById(ids, realmId));
  const byId = new Map<number, ItemWithPrice>(prices.data?.items.map((item) => [item.id, item]));
  const rows = watched.flatMap((entry) => {
    const item = byId.get(entry.itemId);
    return item ? [{ entry, item, reached: reachedTarget(entry, item.latestPrice?.minPrice) }] : [];
  });
  return { ...prices, ready, watched, rows };
}
