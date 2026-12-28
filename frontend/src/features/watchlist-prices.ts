import { fetchItemsById, fetchListedPets, type ItemWithPrice, type ListedPet } from "@/lib/api";
import { useSelectedRealm } from "@/lib/selected-realm";
import { useApi } from "@/lib/use-api";
import { useNow } from "@/lib/use-now";
import { reachedTarget, useWatchlist, watchKey } from "@/lib/watchlist";

/** Prices arrive once an hour, at a minute that varies. */
const REFRESH_MS = 10 * 60_000;

/** A pet as a row of its own, beside items that have one price each. */
const petRow = (itemId: number, pet: ListedPet): ItemWithPrice => ({
  id: itemId, pet: pet.name, name: pet.name, icon: pet.icon, itemQuality: pet.quality, qualityRank: null, isReagent: false, isCraftedOutput: false,
  itemClass: "Battle pet", marketType: "realm", priceSource: "realm", realmLatestPrice: null,
  latestPrice: pet.price === null ? null : { minPrice: pet.price, avgPrice: pet.price, medianPrice: null },
  regionLatestPrice: { minPrice: pet.usual, avgPrice: pet.usual, medianPrice: pet.usual },
});

/** Watched items joined with current prices, in the order they were added. */
export function useWatchlistPrices(enabled = true) {
  const { ready, items: watched } = useWatchlist();
  const realm = useSelectedRealm();
  const now = useNow();
  const realmId = realm.status === "ready" ? realm.selectedId : undefined;
  const ids = watched.filter((entry) => entry.pet === undefined).map((entry) => entry.itemId);
  const pets = watched.length > ids.length;
  const key = enabled && ready && now !== null && watched.length > 0 && realm.status !== "loading" ? `${ids.join(",")}:${pets}:${realmId ?? "eu"}:${Math.floor(now / REFRESH_MS)}` : null;
  const prices = useApi(key, async () => {
    const [items, listed] = await Promise.all([ids.length ? fetchItemsById(ids, realmId) : null, pets ? fetchListedPets(realmId) : null]);
    return { items: items?.items ?? [], pets: listed?.pets ?? [] };
  });
  const byId = new Map(prices.data?.items.map((item) => [item.id, item]));
  const byName = new Map(prices.data?.pets.map((pet) => [pet.name, pet]));
  const rows = watched.flatMap((entry) => {
    const pet = entry.pet === undefined ? undefined : byName.get(entry.pet);
    const item = pet ? petRow(entry.itemId, pet) : entry.pet === undefined ? byId.get(entry.itemId) : undefined;
    return item ? [{ key: watchKey(entry), entry, item, reached: reachedTarget(entry, item.latestPrice?.minPrice) }] : [];
  });
  return { ...prices, ready, watched, rows };
}
