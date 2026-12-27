import { useSyncExternalStore } from "react";

const STEP_MS = 30_000;
const subscribe = (callback: () => void) => {
  const timer = setInterval(callback, STEP_MS);
  return () => clearInterval(timer);
};

/** Current time, refreshed twice a minute. Null until the browser takes over from the server render. */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / STEP_MS) * STEP_MS, () => null);
}
