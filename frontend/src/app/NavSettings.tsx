"use client";

import { useId, useRef, useState } from "react";
import { Star } from "@/components/WatchButton";
import { FOREVER, HOUSES } from "@/lib/game";
import { MAX_OWN_REALMS, ownRealms, toggleOwnRealm } from "@/lib/own-realms";
import { matchesRealm } from "@/lib/realm-label";
import { selectedRealm, useSelectedRealm } from "@/lib/selected-realm";
import { updateHistoryQuery } from "@/lib/history-view";

export default function NavSettings() {
  return FOREVER ? <HousePicker /> : <RealmPicker />;
}

function HousePicker() {
  const { selectedId } = useSelectedRealm();
  return <select aria-label="Auction house" value={selectedId ?? ""} onChange={(event) => choose(Number(event.target.value))} className="button realm-button max-sm:min-w-0 max-sm:flex-1 max-sm:px-2">
    {selectedId === null && <option value="" />}
    {HOUSES.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
  </select>;
}

function choose(id: number) {
  if (new URLSearchParams(window.location.search).has("realm")) updateHistoryQuery({ realm: String(id) });
  selectedRealm.select(id);
}

function RealmPicker() {
  const realm = useSelectedRealm();
  const selected = realm.options.find((option) => option.id === realm.selectedId);
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [query, setQuery] = useState("");
  const { value: own } = ownRealms.use();
  // The order stays while the dialog is open, so a starred realm does not jump away.
  const [first, setFirst] = useState<readonly number[]>([]);
  const matches = realm.options.filter((option) => matchesRealm(option.fullLabel, query))
    .sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)));
  const unavailable = realm.status === "error" || (realm.status === "selection-required" && realm.options.length === 0);
  const label = realm.status === "loading" ? "Loading realms…" : unavailable ? "Realms unavailable" : selected?.label ?? "Select a realm…";

  return <div className="flex min-w-0 items-center gap-2 max-sm:flex-1">
    <button ref={trigger} type="button" aria-haspopup="dialog" aria-label={`Connected realm: ${label}`}
      disabled={realm.status === "loading" || unavailable}
      onClick={() => {
        setQuery("");
        setFirst(own);
        dialog.current?.showModal();
        search.current?.focus();
      }}
      className="button realm-button max-sm:w-full sm:max-w-52 justify-between">
      <span className="min-w-0 truncate">{label}</span>
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4 shrink-0"><path d="m4 6 4 4 4-4" /></svg>
    </button>
    {unavailable && <button type="button" onClick={() => void selectedRealm.retry()} className="min-h-11 px-2 text-sm text-accent" aria-label="Retry loading realms">Retry</button>}

    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
      onClose={() => trigger.current?.focus()}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto overscroll-contain rounded-md border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/60">
      <div className="z-10 border-b border-border bg-card px-5 pb-4 pt-3 sm:sticky sm:top-0">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h2 id={titleId} className="min-w-0 text-lg font-semibold">Choose your realm</h2>
          <button type="button" className="min-h-11 shrink-0 px-2 text-sm text-accent hover:underline" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        <p id={descriptionId} className="mt-1 text-sm leading-6 text-muted">Search any EU realm. Connected realms share an auction house; commodities use EU-wide prices. Star up to {MAX_OWN_REALMS} realms you play on to trade between them.</p>
        <label className="mt-4 block text-sm font-medium">Search realms
          <input ref={search} type="search" value={query} autoComplete="off" spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            className="mt-2 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base"
            placeholder="Realm name, e.g. Tarren Mill" />
        </label>
        <p className="mt-3 text-xs text-muted" role="status">{matches.length} {matches.length === 1 ? "connected market" : "connected markets"}</p>
      </div>
      {matches.length ? <ul aria-label="Matching realms" className="divide-y divide-border px-3 pb-3">
        {matches.map((option) => <li key={option.id} className="flex items-center gap-1">
          <button type="button" onClick={() => { choose(option.id); dialog.current?.close(); }} aria-pressed={option.id === realm.selectedId}
            className="flex min-h-14 min-w-0 flex-1 items-start justify-between gap-3 rounded-lg px-3 py-4 text-left text-sm leading-6 hover:bg-card-hover aria-pressed:bg-card-hover">
            <span className="min-w-0 break-words">{option.fullLabel}</span>
            {option.id === realm.selectedId && <span aria-hidden="true" className="shrink-0 text-xs font-medium text-accent">Selected</span>}
          </button>
          <button type="button" aria-pressed={own.includes(option.id)} aria-label={`I play on ${option.label}`} disabled={!own.includes(option.id) && own.length >= MAX_OWN_REALMS} onClick={() => toggleOwnRealm(option.id)}
            className="grid size-11 shrink-0 place-items-center rounded text-muted hover:text-accent disabled:opacity-40 aria-pressed:text-accent">
            <Star filled={own.includes(option.id)} />
          </button>
        </li>)}
      </ul> : <div className="px-5 py-6">
        <p className="text-sm">No realms match “{query}”. Try another name or check the spelling.</p>
        <button type="button" className="mt-3 min-h-11 text-sm text-accent hover:underline" onClick={() => { setQuery(""); search.current?.focus(); }}>Show all realms</button>
      </div>}
    </dialog>
  </div>;
}
