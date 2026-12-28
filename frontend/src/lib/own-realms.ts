import { createSaved } from "./saved";

export const MAX_OWN_REALMS = 8;

/** Realms the visitor has characters on, besides the selected one. */
export const ownRealms = createSaved("own-realms-v1", (stored): number[] =>
  Array.isArray(stored) ? [...new Set(stored.filter((id): id is number => Number.isInteger(id) && id > 0))].slice(0, MAX_OWN_REALMS) : []);

export function toggleOwnRealm(id: number): void {
  const realms = ownRealms.get();
  ownRealms.set(realms.includes(id) ? realms.filter((realm) => realm !== id) : [...realms, id]);
}
