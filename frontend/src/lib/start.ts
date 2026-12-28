import { useSyncExternalStore } from "react";
import { FOREVER, GAME_KEY, HOUSE_KEY, REALM_KEY } from "./game";
import { selectedRealm } from "./selected-realm";

export type Game = "retail" | "forever";
const HERE: Game = FOREVER ? "forever" : "retail";
const listeners = new Set<() => void>();

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* The choice still works for this visit. */ }
}

/** The site opens with this game from now on. */
export function saveGame(game: Game): void {
  save(GAME_KEY, game);
  for (const listener of listeners) listener();
}

/** Remembers the game and the realm or auction house to use in it. Returns where to go when that is the other site. */
export function start(game: Game, marketId: number): string | null {
  if (game === HERE) selectedRealm.select(marketId);
  else save(game === "forever" ? HOUSE_KEY : REALM_KEY, String(marketId));
  saveGame(game);
  return game === HERE ? null : game === "forever" ? "/forever" : "/";
}

function nothingSaved(): boolean {
  // Without storage the question would come back on every visit.
  try { return [GAME_KEY, REALM_KEY, HOUSE_KEY].every((key) => localStorage.getItem(key) === null); } catch { return false; }
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  const stop = selectedRealm.subscribe(notify);
  return () => { listeners.delete(notify); stop(); };
}

/** Whether this browser has no game, realm or auction house saved yet. */
export const useFirstVisit = () => useSyncExternalStore(subscribe, nothingSaved, () => false);
