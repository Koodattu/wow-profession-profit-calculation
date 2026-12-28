"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import ItemTable from "@/components/ItemTable";
import { Notice } from "@/components/Panel";
import type { SortState } from "@/components/SortHeader";
import { useItemBrowser } from "@/features/item-browser";
import { fetchMarketOverview } from "@/lib/api";
import { DAYS_NEEDED, earlyText } from "@/lib/early-days";
import { BASE_PATH } from "@/lib/game";
import { useLinkedHistoryRealm } from "@/lib/history-view";
import { DEFAULT_SORT, FILTER_KEYS, readMarketFilters } from "@/lib/market-filters";
import { useApi } from "@/lib/use-api";
import MarketFilters from "./MarketFilters";

type Filter = "all" | "commodity" | "realm";
const PAGE_SIZE = 100;

// Each view is a sort, and "traded" where a change in a barely traded item would mean nothing.
const VIEWS: ReadonlyArray<{ label: string; sort: string | null; traded: "true" | null }> = [
  { label: "Most traded", sort: null, traded: null },
  { label: "Rising", sort: "week-desc", traded: "true" },
  { label: "Falling", sort: "week-asc", traded: "true" },
  { label: "Below usual", sort: "usual-asc", traded: "true" },
  { label: "Above usual", sort: "usual-desc", traded: "true" },
  { label: "Running out", sort: "supply-asc", traded: "true" },
  { label: "Piling up", sort: "supply-desc", traded: "true" },
];

function writeLocation(changes: Record<string, string | null>, replace = false) {
  const next = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  window.history[replace ? "replaceState" : "pushState"](null, "", `${BASE_PATH}/items${next.size ? `?${next}` : ""}`);
}

export default function ItemsClient() {
  const params = useSearchParams();
  const query = params.toString();
  const parsed = useMemo(() => readMarketFilters(new URLSearchParams(query)), [query]);
  const committedSearch = (params.get("search") ?? "").slice(0, 100);
  const filter: Filter = params.get("type") === "commodity" ? "commodity" : params.get("type") === "realm" ? "realm" : "all";
  const linkedRealm = useLinkedHistoryRealm(filter !== "commodity");
  const requestedPage = Number(params.get("page") ?? 1);
  const page = Number.isInteger(requestedPage) ? Math.min(5_000, Math.max(1, requestedPage)) : 1;
  const [draft, setDraft] = useState<{ source: string; value: string } | null>(null);
  const search = draft?.source === committedSearch ? draft.value : committedSearch;
  const marketHref = `/items${params.size ? `?${params}` : ""}`;
  const sort = params.get("sort") ?? DEFAULT_SORT;
  const [sortKey, direction] = sort.split("-");

  function updateLocation(changes: Record<string, string | null>) {
    const nextType = Object.hasOwn(changes, "type") ? changes.type : filter;
    writeLocation({ page: null, search: search.trim() || null, ...changes,
      ...(nextType === "commodity" ? { realm: null } : linkedRealm.realm.status === "ready" ? { realm: String(linkedRealm.realm.selectedId) } : {}) });
  }
  function clearFilters() {
    setDraft(null);
    updateLocation(Object.fromEntries(FILTER_KEYS.map(key => [key, null])));
  }
  const setSort = (next: SortState) => updateLocation({ sort: `${next.key}-${next.direction}` });

  useEffect(() => {
    if (search.trim() === committedSearch) return;
    const timer = setTimeout(() => {
      writeLocation({ search: search.trim() || null, page: null }, true);
    }, 250);
    return () => clearTimeout(timer);
  }, [committedSearch, search]);

  const request = useMemo(
    () => ({
      ...parsed.filters,
      sort: parsed.filters.sort ?? DEFAULT_SORT,
      type: filter === "all" ? undefined : filter,
      search: committedSearch || undefined,
      page,
      limit: PAGE_SIZE,
    }),
    [committedSearch, filter, page, parsed.filters],
  );
  const market = useItemBrowser(request, undefined, !parsed.invalid && !linkedRealm.pending && !linkedRealm.invalid);
  const { data } = market;
  const [shown, setShown] = useState(data);
  if (data && data !== shown) setShown(data);
  // Keep the previous rows on screen while the next ones load; a flash of nothing loses the reader's place.
  const rows = data ?? (market.status === "loading" ? shown : null);
  // Without sales on record the first view falls back to the number of listings, and says so.
  const listedOnly = rows !== null && rows.items.length > 0 && !rows.items.some(({ stats }) => stats?.turnover);
  const nothingTraded = rows?.items.length === 0 && params.get("traded") === "true";
  const { data: overview } = useApi(nothingTraded ? "overview" : null, fetchMarketOverview);
  const early = nothingTraded && overview && overview.days < DAYS_NEEDED ? overview.days : null;
  const usable = !parsed.invalid && !linkedRealm.invalid && !linkedRealm.pending;

  return <div className="fill-page gap-3 lg:flex-row">
    <MarketFilters params={new URLSearchParams(query)} search={search} onSearch={(value) => setDraft({ source: committedSearch, value })} onChange={updateLocation} onClear={clearFilters} />
    <div className="panel fill-column min-w-0">
      <div className="panel-head">
        <h1 className="font-title mr-2 text-lg leading-none">Market</h1>
        <div role="group" aria-label="View" className="segmented">
          {VIEWS.map((view) => <button key={view.label} type="button" aria-pressed={params.get("sort") === view.sort && params.get("traded") === view.traded}
            onClick={() => updateLocation({ sort: view.sort, traded: view.traded })}>{view.sort === null && sort === DEFAULT_SORT && listedOnly ? "Most listed" : view.label}</button>)}
        </div>
        <p className="ml-auto text-xs text-muted" role="status">{usable && data ? `${data.total.toLocaleString("en-GB")} ${data.total === 1 ? "item" : "items"}` : ""}</p>
        {usable && data && data.totalPages > 1 && <div className="flex items-center gap-1 text-xs text-muted">
          <PageButton label="Previous page" path="m10 3-5 5 5 5" disabled={data.page <= 1} onClick={() => updateLocation({ page: String(data.page - 1) })} />
          <span>{data.page} / {data.totalPages.toLocaleString("en-GB")}</span>
          <PageButton label="Next page" path="m6 3 5 5-5 5" disabled={data.page >= data.totalPages} onClick={() => updateLocation({ page: String(data.page + 1) })} />
        </div>}
      </div>
      {market.status === "refresh-error" && <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-1.5 text-negative" role="alert">
        Prices did not refresh. These are the last ones loaded.
        <button type="button" className="button" onClick={market.retry}>Try again</button>
      </div>}
      {parsed.invalid ? <Notice alert><p>This link has filters that do not exist.</p><button type="button" className="button mt-3" onClick={clearFilters}>Show the whole market</button></Notice>
        : linkedRealm.invalid ? <Notice alert><p>This link points to a realm that is not available.</p><button type="button" className="button mt-3" onClick={() => writeLocation({ realm: null, page: null })}>Use my realm</button></Notice>
        : market.status === "selection-required" ? <Notice><p>Pick your realm at the top to see its prices.</p><button type="button" className="button mt-3" onClick={() => updateLocation({ type: "commodity" })}>Browse commodities</button></Notice>
        : market.status === "error" ? <Notice alert retry={market.retry}>The market did not load. Your filters are kept.</Notice>
        : !rows ? <Notice>Loading market…</Notice>
        : early !== null ? <Notice>{earlyText(early)}</Notice>
        : rows.items.length === 0 ? <Notice><p>Nothing matches these filters.</p><button type="button" className="button mt-3" onClick={clearFilters}>Clear filters</button></Notice>
        : <div className={`scroll-area ${data ? "" : "opacity-60"}`} role="region" aria-label="Market prices" tabIndex={0} key={`${sort}:${page}`}>
          <ItemTable items={rows.items} label="Market prices" sort={{ key: sortKey, direction: direction === "asc" ? "asc" : "desc" }} onSort={setSort}
            href={(item) => `/items/${item.id}?from=${encodeURIComponent(marketHref)}`} />
        </div>}
    </div>
  </div>;
}

function PageButton({ label, path, disabled, onClick }: { label: string; path: string; disabled: boolean; onClick(): void }) {
  return <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="button min-h-7 w-8 p-0 pointer-coarse:min-h-11 pointer-coarse:w-11">
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
  </button>;
}
