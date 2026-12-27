import { useEffect, useSyncExternalStore } from "react";
import { storageKey } from "./game";

const STORAGE_KEY = storageKey("watchlist-v1");
export const MAX_WATCHED = 200;

export interface WatchedItem {
  itemId: number;
  /** Copper. The item is flagged once it costs this much or less. */
  target: number | null;
}

interface WatchlistState { ready: boolean; items: WatchedItem[] }

const SERVER_STATE: WatchlistState = { ready: false, items: [] };
let state = SERVER_STATE;
const listeners = new Set<() => void>();

function valid(value: unknown): value is WatchedItem {
  if (!value || typeof value !== "object") return false;
  const { itemId, target } = value as WatchedItem;
  return Number.isInteger(itemId) && itemId > 0 && (target === null || (Number.isSafeInteger(target) && target > 0));
}

function publish(items: WatchedItem[]): void {
  state = { ready: true, items };
  for (const listener of listeners) listener();
}

function read(): void {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as { version?: number; items?: unknown[] } | null;
    const items = stored?.version === 1 && Array.isArray(stored.items) ? stored.items.filter(valid) : [];
    publish([...new Map(items.map(({ itemId, target }) => [itemId, { itemId, target }])).values()].slice(0, MAX_WATCHED));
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
  toggle(itemId: number): void {
    const watched = state.items.some((item) => item.itemId === itemId);
    if (!watched && state.items.length >= MAX_WATCHED) return;
    save(watched ? state.items.filter((item) => item.itemId !== itemId) : [...state.items, { itemId, target: null }]);
  },
  setTarget(itemId: number, target: number | null): void {
    save(state.items.map((item) => (item.itemId === itemId ? { itemId, target } : item)));
  },
};

export function useWatchlist() {
  const snapshot = useSyncExternalStore(watchlist.subscribe, watchlist.getSnapshot, () => SERVER_STATE);
  useEffect(() => { watchlist.initialize(); }, []);
  return snapshot;
}

export function reachedTarget(watched: WatchedItem, price: number | null | undefined): boolean {
  return watched.target !== null && price != null && price <= watched.target;
}
