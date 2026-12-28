import { useEffect, useSyncExternalStore } from "react";
import { storageKey } from "./game";

const STORAGE_KEY = storageKey("watchlist-v1");
export const MAX_WATCHED = 200;

export interface WatchedItem {
  itemId: number;
  /** Name of a caged pet, which all share one item. */
  pet?: string;
  /** Copper. The item is flagged once it costs this much or less. */
  target: number | null;
  /** Copper. The item is flagged once it costs this much or more. */
  sellAt?: number;
}

export const watchKey = ({ itemId, pet }: Pick<WatchedItem, "itemId" | "pet">) => pet === undefined ? String(itemId) : `${itemId}:${pet}`;

interface WatchlistState { ready: boolean; items: WatchedItem[] }

const SERVER_STATE: WatchlistState = { ready: false, items: [] };
let state = SERVER_STATE;
const listeners = new Set<() => void>();

function valid(value: unknown): value is WatchedItem {
  if (!value || typeof value !== "object") return false;
  const { itemId, pet, target, sellAt } = value as WatchedItem;
  const price = (copper: unknown) => Number.isSafeInteger(copper) && (copper as number) > 0;
  return Number.isInteger(itemId) && itemId > 0 && (target === null || price(target)) && (sellAt === undefined || price(sellAt))
    && (pet === undefined || (typeof pet === "string" && pet.length > 0 && pet.length <= 100));
}

/** Drops damaged entries, repeated ones and anything the list does not store. */
export function cleanWatched(values: readonly unknown[]): WatchedItem[] {
  const items = values.filter(valid).map(({ itemId, pet, target, sellAt }) => [watchKey({ itemId, pet }), { itemId, pet, target, sellAt }] as const);
  return [...new Map(items).values()].slice(0, MAX_WATCHED);
}

function publish(items: WatchedItem[]): void {
  state = { ready: true, items };
  for (const listener of listeners) listener();
}

function read(): void {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as { version?: number; items?: unknown[] } | null;
    publish(stored?.version === 1 && Array.isArray(stored.items) ? cleanWatched(stored.items) : []);
  } catch {
    publish(state.items);
  }
}

function save(items: WatchedItem[]): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, items })); } catch { /* The list still works until the tab closes. */ }
  publish(items);
}

export const watchlist = {
  initialize() {
    if (state.ready) return;
    read();
    window.addEventListener("storage", (event) => { if (event.key === STORAGE_KEY || event.key === null) read(); });
  },
  getSnapshot: () => state,
  subscribe(callback: () => void) {
    listeners.add(callback);
    return () => { listeners.delete(callback); };
  },
  toggle(itemId: number, pet?: string): void {
    const key = watchKey({ itemId, pet });
    const watched = state.items.some((item) => watchKey(item) === key);
    if (!watched && state.items.length >= MAX_WATCHED) return;
    save(watched ? state.items.filter((item) => watchKey(item) !== key) : [...state.items, { itemId, pet, target: null }]);
  },
  /** Adds items from another device. An item that is already here takes the new prices. */
  merge(values: readonly unknown[]): void { save(cleanWatched([...state.items, ...values])); },
  setPrices(key: string, prices: Partial<Pick<WatchedItem, "target" | "sellAt">>): void {
    save(state.items.map((item) => (watchKey(item) === key ? { ...item, ...prices } : item)));
  },
};

export function useWatchlist() {
  const snapshot = useSyncExternalStore(watchlist.subscribe, watchlist.getSnapshot, () => SERVER_STATE);
  useEffect(() => { watchlist.initialize(); }, []);
  return snapshot;
}

export type Reached = "buy" | "sell" | null;

export function reachedTarget({ target, sellAt }: WatchedItem, price: number | null | undefined): Reached {
  if (price == null) return null;
  return target !== null && price <= target ? "buy" : sellAt !== undefined && price >= sellAt ? "sell" : null;
}
