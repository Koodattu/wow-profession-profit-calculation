import { useEffect, useSyncExternalStore } from "react";
import { storageKey } from "./game";

interface Saved<T> { ready: boolean; value: T }

/** One value kept in this browser and shared between its tabs. `clean` turns whatever was stored into a valid value. */
export function createSaved<T>(name: string, clean: (stored: unknown) => T) {
  const key = storageKey(name);
  const initial: Saved<T> = { ready: false, value: clean(null) };
  let state = initial;
  const listeners = new Set<() => void>();
  function publish(value: T) {
    state = { ready: true, value };
    for (const listener of listeners) listener();
  }
  function read() {
    try { publish(clean(JSON.parse(localStorage.getItem(key) ?? "null"))); } catch { publish(state.value); }
  }
  function initialize() {
    if (state.ready) return;
    read();
    window.addEventListener("storage", (event) => { if (event.key === key || event.key === null) read(); });
  }
  function subscribe(callback: () => void) {
    listeners.add(callback);
    return () => { listeners.delete(callback); };
  }
  return {
    get: () => { initialize(); return state.value; },
    set(value: T) {
      const next = clean(value);
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* It still works until the tab closes. */ }
      publish(next);
    },
    use(): Saved<T> {
      const snapshot = useSyncExternalStore(subscribe, () => state, () => initial);
      useEffect(initialize, []);
      return snapshot;
    },
  };
}

/** Whole numbers above zero by ID, such as owned units by item. */
export const cleanCounts = (max: number) => (stored: unknown): Record<string, number> => {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, number] => /^[1-9]\d{0,9}$/.test(entry[0]) && Number.isInteger(entry[1]) && entry[1] > 0 && entry[1] <= max).slice(0, 1_000));
};
