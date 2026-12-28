"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { fetchGearListings, fetchGearVariants, type GearListingsResponse, type GearVariant, type GearVariantsResponse, type Item } from "@/lib/api";
import ItemIcon from "@/components/ItemIcon";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import { FOREVER } from "@/lib/game";
import { getItemQualityClass } from "@/lib/item-quality";
import { sellRateText } from "@/lib/sales";
import { useSelectedRealm, type RealmOption } from "@/lib/selected-realm";
import { formatPrice } from "@/lib/money";
import { useApi } from "@/lib/use-api";
import styles from "./ItemMarket.module.css";

const emptyFilters = { level: "", track: "", stat: "", secondStat: "", tag: "", socket: "" };
const primaryStats = new Set([3, 4, 5, 7, 71, 72, 73, 74]);

/** Recipes, bags and the like have no level, stats or upgrades worth reporting as missing. */
const isGear = (item: Item) => item.itemClass === null || ["Armor", "Weapon", "Profession"].includes(item.itemClass);

export function versionName(variant: GearVariant): string {
  return [variant.itemLevel === null ? "Item level unavailable" : `ilvl ${variant.itemLevel}`,
    upgradeName(variant),
  ].filter(Boolean).join(" · ");
}

const level = (variant: GearVariant) => variant.itemLevel ?? variant.pet?.level ?? null;

/** Forever versions are named by their suffix: "Eternal Gloves of the Bear". */
const fullName = (item: Item, variant: GearVariant) => [item.name, variant.suffix].filter(Boolean).join(" ");

function statNames(variant: GearVariant): string {
  return variant.stats.filter((stat) => !primaryStats.has(stat.id)).map((stat) => stat.name).join(" / ");
}

/** As players write them, so that a pair fits its column. */
const shortStats = (variant: GearVariant) => statNames(variant).replace("Critical Strike", "Crit").replace("Versatility", "Vers");

const upgradeName = ({ upgrade }: GearVariant) => upgrade && (upgrade.fullName ?? `${upgrade.name ?? "Upgrade"} ${upgrade.level}/${upgrade.max}`);
const counted = (count: number, noun: string) => `${count.toLocaleString("en-GB")} ${noun}${count === 1 ? "" : "s"}`;

export default function GearMarket({ item, initialScope = "realm", pet, spacious = false }: {
  item: Item; initialScope?: "realm" | "eu"; pet?: string;
  /** There is room to show the listings of an item with a single version without opening it. */
  spacious?: boolean;
}) {
  const realmState = useSelectedRealm();
  const realmId = realmState.status === "ready" ? realmState.selectedId : null;
  const localRealm = realmState.options.find((realm) => realm.id === realmId);
  const { data, loading, failed, retry } = useApi(`${item.id}:${pet ?? ""}`, () => fetchGearVariants(item.id, pet));
  const [filters, setFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [scope, setScope] = useState(initialScope);
  const allRealms = !FOREVER && (scope === "eu" || realmId === null);
  const [sort, setSort] = useState("price");
  const [selection, setSelection] = useState<{ variant: GearVariant; realmId: number } | null>(null);

  const variants = data?.variants ?? [];
  const plain = (variant: GearVariant) => !isGear(item) && !variant.stats.length && !variant.upgrade && !variant.tags.length;
  const filtered = variants.filter((variant) => (!filters.level || String(variant.itemLevel) === filters.level)
    && (!filters.track || (filters.track === "none" ? !variant.upgrade : String(variant.upgrade?.group) === filters.track))
    && (!filters.stat || variant.stats.some((value) => String(value.id) === filters.stat))
    && (!filters.secondStat || variant.stats.some((value) => String(value.id) === filters.secondStat))
    && (!filters.tag || variant.tags.includes(filters.tag))
    && (!filters.socket || (filters.socket === "yes" ? variant.sockets > 0 : variant.sockets === 0)));
  const offers = filtered.flatMap((variant) => {
    const realms = variant.realms.filter((realm) => allRealms || realm.connectedRealmId === realmId)
      .toSorted((a, b) => a.minBuyout - b.minBuyout || a.connectedRealmId - b.connectedRealmId);
    return realms.length ? [{ variant, cheapest: realms[0], listings: realms.reduce((sum, realm) => sum + realm.numAuctions, 0) }] : [];
  }).sort((a, b) => (sort === "level" ? (level(b.variant) ?? -1) - (level(a.variant) ?? -1)
    : sort === "listings" ? b.listings - a.listings : 0)
    || a.cheapest.minBuyout - b.cheapest.minBuyout || a.variant.key.localeCompare(b.variant.key));

  const levels = [...new Set(variants.flatMap((variant) => variant.itemLevel === null ? [] : [variant.itemLevel]))].sort((a, b) => b - a);
  const tracks = [...new Map(variants.flatMap((variant) => variant.upgrade ? [[variant.upgrade.group, variant.upgrade] as const] : [])).values()];
  const stats = [...new Map(variants.flatMap((variant) => variant.stats.filter((stat) => !primaryStats.has(stat.id)).map((stat) => [stat.id, stat] as const))).values()].sort((a, b) => a.name.localeCompare(b.name));
  const tags = [...new Set(variants.flatMap((variant) => variant.tags))].sort();
  const hasLevels = levels.length + Number(variants.some((variant) => variant.itemLevel === null)) > 1;
  const hasFilters = variants.length > 1 && (tracks.length > 0 || hasLevels || stats.length > 1 || tags.length > 1 || variants.some((variant) => variant.sockets > 0));
  const matchingRealms = new Set(filtered.flatMap((variant) => variant.realms.map((realm) => realm.connectedRealmId))).size;
  const lowestPrice = offers.length ? Math.min(...offers.map((offer) => offer.cheapest.minBuyout)) : null;
  const listingCount = offers.reduce((sum, offer) => sum + offer.listings, 0);
  // Another realm, filter or order starts the list from its top.
  const listKey = JSON.stringify([pet, filters, allRealms, realmId, sort]);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const changeFilter = (key: keyof typeof filters, value: string) => setFilters({ ...filters, [key]: value });

  if (failed) return <div className={`panel detail-offers ${styles.empty}`} role="alert"><h2>Couldn’t load listings</h2><p>Please try again.</p><button className={styles.action} onClick={retry}>Try again</button></div>;
  if (!data || loading) return <div className={`panel detail-offers ${styles.empty}`} role="status">Loading current offers…</div>;
  if (!variants.length) return <div className={`panel detail-offers ${styles.empty}`}><h2>No buyout listings right now</h2><p>This item isn’t listed in the latest auction house prices. Check back after the next hourly refresh.</p></div>;

  const withStats = !FOREVER && offers.some(({ variant }) => statNames(variant));
  const withSales = FOREVER && offers.some(({ variant }) => variant.sales?.price != null || variant.sales?.sellRate != null);
  // A level that every version shares is said once, above the list.
  const withLevels = hasLevels && offers.some(({ variant }) => !plain(variant));
  const sharedLevel = !withLevels && !plain(variants[0]) ? variants[0].itemLevel : null;
  return <section className={`detail-market ${styles.market}`} aria-label="Item versions and listings">
    {(!FOREVER || hasFilters) && <div className={`panel detail-filters ${styles.controls}`}>
      {!FOREVER && <>
        <div className="segmented" role="group" aria-label="Listing scope">
          <button aria-pressed={!allRealms} disabled={!localRealm} title={localRealm?.fullLabel} onClick={() => setScope("realm")}>{localRealm?.label ?? "Your realm"}</button>
          <button aria-pressed={allRealms} onClick={() => setScope("eu")}>All EU realms</button>
        </div>
        <dl className={styles.marketSummary}>
          <div><dt>Cheapest</dt><dd><Money value={lowestPrice} /></dd></div>
          <div><dt>Realms selling</dt><dd>{matchingRealms} of {realmState.options.length || "–"}</dd></div>
        </dl>
      </>}
      {hasFilters && <>
        <button className={styles.mobileFilterToggle} aria-expanded={filtersOpen} aria-controls={`item-filters-${item.id}`} onClick={() => setFiltersOpen(!filtersOpen)}>Filters{filterCount > 0 && ` (${filterCount})`} {filtersOpen ? "−" : "+"}</button>
        <div id={`item-filters-${item.id}`} className={styles.filters} data-open={filtersOpen}>
          {tracks.length > 0 && <Filter label="Upgrade track" value={filters.track} onChange={(value) => changeFilter("track", value)}><option value="">Any track</option>{tracks.map((track) => <option key={track.group} value={track.group}>{track.name ?? "Upgrade"} · {track.max} ranks</option>)}{variants.some((v) => !v.upgrade) && <option value="none">No upgrade track</option>}</Filter>}
          {hasLevels && <Filter label="Item level" value={filters.level} onChange={(value) => changeFilter("level", value)}><option value="">Any item level</option>{levels.map((level) => <option key={level} value={level}>{level}</option>)}{variants.some((v) => v.itemLevel === null) && <option value="null">Unknown item level</option>}</Filter>}
          {stats.length > 1 && <>
            <Filter label="Stat" value={filters.stat} onChange={(value) => setFilters({ ...filters, stat: value, secondStat: value === filters.secondStat ? "" : filters.secondStat })}><option value="">Any stat</option>{stats.map((stat) => <option key={stat.id} value={stat.id}>{stat.name}</option>)}</Filter>
            <Filter label="Additional stat" value={filters.secondStat} onChange={(value) => changeFilter("secondStat", value)}><option value="">Any second stat</option>{stats.filter((stat) => String(stat.id) !== filters.stat).map((stat) => <option key={stat.id} value={stat.id}>{stat.name}</option>)}</Filter>
          </>}
          {tags.length > 1 && <Filter label="Source" value={filters.tag} onChange={(value) => changeFilter("tag", value)}><option value="">Any source</option>{tags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}</Filter>}
          {variants.some((v) => v.sockets > 0) && <Filter label="Sockets" value={filters.socket} onChange={(value) => changeFilter("socket", value)}><option value="">Any sockets</option><option value="yes">With sockets</option><option value="no">Without sockets</option></Filter>}
          {filterCount > 0 && <button className={styles.textButton} onClick={() => setFilters(emptyFilters)}>Reset ({filterCount})</button>}
        </div>
      </>}
    </div>}
    <div className="detail-offers">
      <div className="panel detail-list">
        <div className="panel-head">
          <h2 aria-live="polite">{counted(offers.length, "version")}{!FOREVER && <>{" "}<span className="text-muted">{allRealms ? "across EU realms" : `on ${localRealm?.label}`}</span></>}</h2>
          <span className="text-xs text-muted">{counted(listingCount, "listing")}</span>
          {sharedLevel !== null && <span className="text-xs text-muted">Item level {sharedLevel}</span>}
          {variants.length > 1 && <label className="ml-auto flex items-center gap-2 text-xs text-muted">Sort by<select className="control h-7 px-2 text-xs" value={sort} onChange={(event) => setSort(event.target.value)}><option value="price">Lowest price</option>{(withLevels || pet) && <option value="level">{pet ? "Highest level" : "Highest item level"}</option>}<option value="listings">Most listings</option></select></label>}
        </div>
        {offers.length === 0 ? <div className={styles.empty}><h3>No matching offers{!allRealms && !FOREVER && ` on ${localRealm?.label}`}</h3><p>{matchingRealms > 0 && !FOREVER ? `Matching versions are available on ${matchingRealms} other realm groups.` : "Try a different item level, upgrade track, or stat combination."}</p><div className={styles.emptyActions}>{!allRealms && !FOREVER && <button className={styles.action} onClick={() => setScope("eu")}>Search all EU realms</button>}{filterCount > 0 && <button className={styles.textButton} onClick={() => setFilters(emptyFilters)}>Reset filters</button>}</div></div>
          : <div key={listKey} className="scroll-area" role="region" aria-label="Versions" tabIndex={0}>
            <table className={`grid-table sticky-head ${styles.versions}`}>
              <thead><tr>
                {withLevels && <th scope="col" className="num">ilvl</th>}
                <th scope="col">Version</th>
                {withStats && <th scope="col" className={styles.wide}>Stats</th>}
                <th scope="col" className="num">Lowest buyout</th>
                {withSales && <><th scope="col" className="num">Sells for</th><th scope="col" className="num">Sell rate</th></>}
                {!FOREVER && <th scope="col" className={allRealms ? styles.wide : `num ${styles.wide}`}>{allRealms ? "Realm" : "Realms"}</th>}
                <th scope="col" className={`num ${styles.wide}`}>Listings</th>
              </tr></thead>
              <tbody>{offers.map(({ variant, cheapest, listings }) => {
                const realm = realmState.options.find((option) => option.id === cheapest.connectedRealmId);
                const realmLabel = realm?.label ?? `Realm ${cheapest.connectedRealmId}`;
                const label = plain(variant) ? variant.pet ? `${variant.pet.name}, level ${variant.pet.level}` : item.name : FOREVER ? fullName(item, variant) : `${versionName(variant)}, ${statNames(variant) || "no secondary stats"}`;
                return <tr key={variant.key}>
                  {withLevels && <td className={`num ${styles.level}`}>{variant.itemLevel ?? "–"}</td>}
                  <th scope="row" className={withStats ? undefined : "fill"}>
                    <button className={`row-link ${styles.version}`} aria-label={`View listings for ${label}, from ${formatPrice(cheapest.minBuyout)}`} onClick={() => setSelection({ variant, realmId: cheapest.connectedRealmId })}><VersionText item={item} variant={variant} plain={plain(variant)} /></button>
                    {withStats && <span className={styles.narrow}>{shortStats(variant) || "–"}</span>}
                  </th>
                  {withStats && <td className={styles.wide}>{shortStats(variant) || "–"}</td>}
                  <td className="num"><span className="font-semibold"><Money value={cheapest.minBuyout} /></span><span className={styles.narrow}>{allRealms && !FOREVER ? realmLabel : counted(listings, "listing")}</span></td>
                  {withSales && <><td className="num"><Money value={variant.sales?.price} /></td><td className="num">{variant.sales?.sellRate == null ? "–" : sellRateText(variant.sales.sellRate)}</td></>}
                  {!FOREVER && <td className={allRealms ? styles.wide : `num text-muted ${styles.wide}`} title={allRealms ? realm?.fullLabel : undefined}>{allRealms ? realmLabel : variant.realms.length}</td>}
                  <td className={`num text-muted ${styles.wide}`}>{listings.toLocaleString("en-GB")}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
      </div>
      {spacious && variants.length === 1 && offers.length === 1 && <div className={`panel scroll-area ${styles.onlyVersion}`}>
        <BuyoutListings key={offers[0].cheapest.connectedRealmId} item={item} variant={offers[0].variant} realmId={offers[0].cheapest.connectedRealmId} />
      </div>}
    </div>
    {selection && <OfferDetails key={`${selection.variant.key}:${selection.realmId}`} item={item} plain={plain(selection.variant)} variant={selection.variant} initialRealmId={selection.realmId} realms={realmState.options} dataVersion={data.dataVersion} onClose={() => setSelection(null)} />}
  </section>;
}

/** What sets a version apart from the others: its upgrade rank, its suffix, or for a pet its level. */
function VersionText({ item, variant, plain }: { item: Item; variant: GearVariant; plain: boolean }) {
  if (plain) {
    const quality = variant.pet?.quality ?? item.itemQuality;
    return <><ItemIcon icon={variant.pet?.icon ?? item.icon} quality={quality} size={20} /><span className={getItemQualityClass(quality)}>{variant.pet?.name ?? item.name}</span>{variant.pet?.level != null && <span className="text-muted">Level {variant.pet.level}</span>}</>;
  }
  if (FOREVER) return <span className={`min-w-0 ${getItemQualityClass(item.itemQuality)}`}><ItemName>{variant.suffix ?? item.name}</ItemName></span>;
  const tags = variant.tags.join(" · ");
  const upgrade = upgradeName(variant);
  return <><span>{upgrade ?? (tags || (variant.detailsIncomplete ? "Version details unavailable" : "Standard"))}</span>
    {upgrade && tags && <span className="text-muted">{tags}</span>}
    {variant.sockets > 0 && <span className="text-muted">{counted(variant.sockets, "socket")}</span>}</>;
}

function Filter({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className={styles.filter}><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{children}</select></label>;
}

/** Stands at the end of a list that is loaded in parts, and asks for the next part once it is scrolled into view. */
function MoreListings({ onReached }: { onReached: () => void }) {
  const element = useRef<HTMLParagraphElement>(null);
  const reached = useEffectEvent(onReached);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) reached(); });
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, []);
  return <p ref={element} role="status" className="py-3 text-center text-xs text-muted">Loading more listings…</p>;
}

/** Every auction of one version on one realm. */
function BuyoutListings({ item, variant, realmId }: { item: Item; variant: GearVariant; realmId: number }) {
  const [pages, setPages] = useState<GearListingsResponse[]>([]);
  const [wanted, setWanted] = useState(1);
  const [failed, setFailed] = useState(false);
  const quote = variant.realms.find((quote) => quote.connectedRealmId === realmId)!;
  const loaded = pages.length;
  const data = pages.at(-1);
  // Listings can move between pages when prices refresh while the list is open.
  const listings = [...new Map(pages.flatMap((page) => page.listings).map((listing) => [listing.id, listing])).values()];

  useEffect(() => {
    if (failed || loaded >= wanted) return;
    let active = true;
    fetchGearListings(item.id, realmId, variant.key, loaded + 1).then((page) => { if (active) setPages((pages) => [...pages, page]); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [item.id, realmId, variant.key, loaded, wanted, failed]);

  const failure = failed && <div role="alert" className={styles.empty}><p>Couldn’t load these listings.</p><button className={styles.action} onClick={() => setFailed(false)}>Try again</button></div>;
  return <section aria-label="Buyout listings" className={styles.listings}>
    <h3>Buyout listings <span>{data?.total ?? quote.numAuctions}</span></h3>
    {!data ? failure || <p className={styles.empty} role="status">Loading listings…</p>
      : !data.detailsAvailable ? <p className={styles.empty}>Listing details will appear after the next hourly refresh.</p>
      : listings.length === 0 ? <p className={styles.empty}>These listings are no longer in the latest snapshot. Reopen the item page for current offers.</p>
      : <><table><thead><tr><th>Buyout total</th><th>Quantity</th><th>Time left</th></tr></thead><tbody>{listings.map((listing) => <tr key={listing.id}>
        <td><strong>{formatPrice(listing.buyout)}</strong>{listing.quantity > 1 && <small>{formatPrice(Math.round(listing.buyout / listing.quantity))} each</small>}<small><a href={variant.wowhead.url} data-wowhead={variant.wowhead.tooltip} target="_blank" rel="noopener noreferrer" aria-label={`View item tooltip for auction ${listing.id}`}>#{listing.id}</a></small></td>
        <td>{listing.quantity.toLocaleString()}</td><td>{({ SHORT: "< 30 min", MEDIUM: "30 min–2 hr", LONG: "2–12 hr", VERY_LONG: "> 12 hr" } as Record<string, string>)[listing.timeLeft ?? ""] ?? "—"}</td>
      </tr>)}</tbody></table>{failure || (loaded < data.totalPages && <MoreListings key={loaded} onReached={() => setWanted(loaded + 1)} />)}</>}
    <p className={styles.footnote}>Snapshot from {new Date(data?.observedAt ?? quote.observedAt).toLocaleString()}. Listings may have sold since the last refresh.</p>
  </section>;
}

function OfferDetails({ item, plain, variant, initialRealmId, realms, dataVersion, onClose }: {
  item: Item; plain: boolean; variant: GearVariant; initialRealmId: number; realms: RealmOption[]; dataVersion: GearVariantsResponse["dataVersion"]; onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const [realmId, setRealmId] = useState(initialRealmId);
  const quotes = variant.realms.toSorted((a, b) => a.minBuyout - b.minBuyout || a.connectedRealmId - b.connectedRealmId);
  const quote = quotes.find((quote) => quote.connectedRealmId === realmId)!;
  const realm = realms.find((realm) => realm.id === realmId);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => { document.body.style.overflow = overflow; previousFocus?.focus(); };
  }, []);

  return <div className={styles.backdrop} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={panel} className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="offer-title" tabIndex={-1} onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
      if (event.key !== "Tab") return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], select:not(:disabled), summary')].filter((element) => element.getClientRects().length > 0);
      const first = controls[0]; const last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel.current)) { event.preventDefault(); first?.focus(); }
    }}>
      <header className={styles.drawerHeader}><span>Offer details</span><button onClick={onClose} aria-label="Close offer details">✕</button></header>
      <div className={styles.drawerBody}>
        <p className={styles.eyebrow}>{item.itemSubclass ?? item.itemClass}{item.inventoryType && ` · ${item.inventoryType}`}</p>
        <h2 id="offer-title">{variant.pet?.name ?? fullName(item, variant)}</h2>
        {variant.pet?.level != null && <p className={styles.drawerVersion}>Level {variant.pet.level}</p>}
        {!plain && <><p className={styles.drawerVersion}>{versionName(variant)}</p>
        {!FOREVER && <p className={styles.drawerStats}>{statNames(variant) || (variant.detailsIncomplete ? "Stats unavailable" : "No secondary stats")}{variant.sockets > 0 && ` · ${variant.sockets} ${variant.sockets === 1 ? "socket" : "sockets"}`}</p>}</>}
        <a className={styles.wowhead} href={variant.wowhead.url} data-wowhead={variant.wowhead.tooltip} target="_blank" rel="noopener noreferrer">View exact item on Wowhead ↗</a>
        {variant.detailsIncomplete && !plain && <p className={styles.footnote}>Some item details are unavailable. Check the Wowhead tooltip for supported stats and effects.</p>}
        {!FOREVER && <div className={styles.realmChoice}><Filter label="Compare this version on other realms" value={String(realmId)} onChange={(value) => setRealmId(Number(value))}>{quotes.map((quote) => {
          const option = realms.find((realm) => realm.id === quote.connectedRealmId);
          return <option key={quote.connectedRealmId} value={quote.connectedRealmId}>{option?.label ?? `Realm ${quote.connectedRealmId}`}: {formatPrice(quote.minBuyout)}</option>;
        })}</Filter><p title={realm?.fullLabel}>{realm?.fullLabel ?? `Realm ${realmId}`}</p></div>}
        <div className={styles.drawerPrice}><span>Lowest buyout per item on {realm?.label ?? `Realm ${realmId}`}</span><strong>{formatPrice(quote.minBuyout)}</strong>{!FOREVER && <small>{quote.minBuyout === quotes[0].minBuyout ? "Lowest price across EU realms for this version" : `EU lowest: ${formatPrice(quotes[0].minBuyout)}`}</small>}</div>
        <BuyoutListings key={realmId} item={item} variant={variant} realmId={realmId} />
        <details className={styles.technicalDetails}><summary>Item version details</summary><p>Bonus IDs: {variant.bonusLists.join(", ") || "None"}</p><p>Modifiers: {variant.modifiers.map((value) => `${value.type}: ${value.value}`).join(", ") || "None"}</p><p>Context: {variant.context ?? "None"}</p>{!FOREVER && <p>Game data: {dataVersion.wowBuild} · Raidbots / SimulationCraft</p>}</details>
      </div>
    </section>
  </div>;
}
