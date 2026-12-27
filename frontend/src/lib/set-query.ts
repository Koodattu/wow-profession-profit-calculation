/** Changes the address bar's query in place. A null value removes its key. */
export function setQuery(changes: Record<string, string | null>) {
  const next = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  window.history.replaceState(null, "", `${window.location.pathname}${next.size ? `?${next}` : ""}`);
}
