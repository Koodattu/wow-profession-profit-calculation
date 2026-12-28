"use client";

import { useWatchlist, watchKey, watchlist } from "@/lib/watchlist";

export function Star({ filled }: { filled: boolean }) {
  return <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" className={filled ? "text-accent" : ""}>
    <path d="M8 1.5 10 5.9l4.8.5-3.6 3.2 1 4.7L8 11.9l-4.2 2.4 1-4.7L1.2 6.4 6 5.9z" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>;
}

export default function WatchButton({ itemId, name, pet, labelled = false }: { itemId: number; name: string; pet?: string; labelled?: boolean }) {
  const { ready, items } = useWatchlist();
  const watched = items.some((item) => watchKey(item) === watchKey({ itemId, pet }));
  return <button type="button" disabled={!ready} aria-pressed={watched} aria-label={labelled ? undefined : `Watch ${name}`}
    onClick={() => watchlist.toggle(itemId, pet)}
    className={labelled ? "button" : `inline-grid size-6 flex-none place-items-center rounded hover:text-accent pointer-coarse:size-11 ${watched ? "text-accent" : "text-muted/60"}`}>
    <Star filled={watched} />
    {labelled && (watched ? "Watching" : "Watch")}
  </button>;
}
