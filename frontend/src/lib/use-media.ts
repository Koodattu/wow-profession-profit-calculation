import { useSyncExternalStore } from "react";

/** Whether the window matches a media query. False while the page comes from the server. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore((notify) => {
    const list = window.matchMedia?.(query);
    list?.addEventListener("change", notify);
    return () => list?.removeEventListener("change", notify);
  }, () => window.matchMedia?.(query).matches ?? false, () => false);
}
