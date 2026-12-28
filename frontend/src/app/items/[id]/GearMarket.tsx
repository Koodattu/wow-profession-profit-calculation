"use client";

import { Fragment, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { fetchGearListings, fetchGearVariants, type GearListingsResponse, type GearVariant, type Item } from "@/lib/api";
import ItemIcon from "@/components/ItemIcon";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import { FOREVER } from "@/lib/game";
import { getItemQualityClass } from "@/lib/item-quality";
import { ownRealms } from "@/lib/own-realms";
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

export default function GearMarket({ item, initialScope = "realm", pet }: { item: Item; initialScope?: "realm" | "eu"; pet?: string }) {
  const realmState = useSelectedRealm();
  const realmId = realmState.status === "ready" ? realmState.selectedId : null;
  const localRealm = realmState.options.find((realm) => realm.id === realmId);
  const { data, loading, failed, retry } = useApi(`${item.id}:${pet ?? ""}`, () => fetchGearVariants(item.id, pet));
  const [filters, setFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [scope, setScope] = useState<"realm" | "own" | "eu">(initialScope);
  const { value: starred } = ownRealms.use();
  const own = realmId === null ? starred : [realmId, ...starred.filter((id) => id !== realmId)];
  const ownScope = scope === "own" && own.length > 1;
  /** Offers can come from more than one realm, so each names its own. */
  const allRealms = !FOREVER && (scope === "eu" || ownScope || realmId === null);
  const [sort, setSort] = useState("price");
  /** The version whose listings are open. An item with a single version starts with it open. */
  const [opened, setOpened] = useState<string | null>();

  const variants = data?.variants ?? [];
  const plain = (variant: GearVariant) => !isGear(item) && !variant.stats.length && !variant.upgrade && !variant.tags.length;
  const filtered = variants.filter((variant) => (!filters.level || String(variant.itemLevel) === filters.level)
    && (!filters.track || (filters.track === "none" ? !variant.upgrade : String(variant.upgrade?.group) === filters.track))
    && (!filters.stat || variant.stats.some((value) => String(value.id) === filters.stat))
    && (!filters.secondStat || variant.stats.some((value) => String(value.id) === filters.secondStat))
    && (!filters.tag || variant.tags.includes(filters.tag))
    && (!filters.socket || (filters.socket === "yes" ? variant.sockets > 0 : variant.sockets === 0)));
  const offers = filtered.flatMap((variant) => {
    const realms = variant.realms.filter((realm) => ownScope ? own.includes(realm.connectedRealmId) : allRealms || realm.connectedRealmId === realmId)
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
  const listKey = JSON.stringify([pet, filters, allRealms, ownScope, realmId, sort]);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const changeFilter = (key: keyof typeof filters, value: string) => setFilters({ ...filters, [key]: value });

  if (failed) return <div className={`panel detail-offers detail-offers-slim ${styles.empty}`} role="alert"><h2>Couldn’t load listings</h2><p>Please try again.</p><button className={styles.action} onClick={retry}>Try again</button></div>;
  if (!data || loading) return <div className={`panel detail-offers detail-offers-slim ${styles.empty}`} role="status">Loading current offers…</div>;
  if (!variants.length) return <div className={`panel detail-offers detail-offers-slim ${styles.empty}`}><h2>No buyout listings right now</h2><p>This item isn’t listed in the latest auction house prices. Check back after the next hourly refresh.</p></div>;

  const withStats = !FOREVER && offers.some(({ variant }) => statNames(variant));
  const withSales = FOREVER && offers.some(({ variant }) => variant.sales?.price != null || variant.sales?.sellRate != null);
  const openKey = opened === undefined && variants.length === 1 ? variants[0].key : opened;
  // A level that every version shares is said once, above the list.
  const withLevels = hasLevels && offers.some(({ variant }) => !plain(variant));
  // Nothing but a name, a price and a count: that fits one line in a slim column.
  const slim = FOREVER && !withSales && !withLevels;
  const sharedLevel = !withLevels && !plain(variants[0]) ? variants[0].itemLevel : null;
  const columnCount = 3 + Number(withLevels) + Number(withStats) + 2 * Number(withSales) + Number(!FOREVER);
  return <section className={`detail-market ${styles.market}`} aria-label="Item versions and listings">
    {(!FOREVER || hasFilters) && <div className={`panel detail-filters ${styles.controls}`}>
      {!FOREVER && <>
        <div className="segmented" role="group" aria-label="Listing scope">
          <button aria-pressed={!allRealms} disabled={!localRealm} title={localRealm?.fullLabel} onClick={() => setScope("realm")}>{localRealm?.label ?? "Your realm"}</button>
          {own.length > 1 && <button aria-pressed={ownScope} onClick={() => setScope("own")}>My realms</button>}
          <button aria-pressed={allRealms && !ownScope} onClick={() => setScope("eu")}>All EU realms</button>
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
    <div className={`detail-offers ${slim ? "detail-offers-slim" : ""}`}>
      <div className="panel detail-list">
        <div className="panel-head">
          <h2 aria-live="polite">{counted(offers.length, "version")}{!FOREVER && <>{" "}<span className="text-muted">{ownScope ? "on my realms" : allRealms ? "across EU realms" : `on ${localRealm?.label}`}</span></>}</h2>
          <span className="text-xs text-muted">{counted(listingCount, "listing")}</span>
          {sharedLevel !== null && <span className="text-xs text-muted">Item level {sharedLevel}</span>}
          {variants.length > 1 && <label className="ml-auto flex items-center gap-2 text-xs text-muted"><span className={slim ? "sr-only" : undefined}>Sort by</span><select className="control h-7 px-2 text-xs" value={sort} onChange={(event) => setSort(event.target.value)}><option value="price">Lowest price</option>{(withLevels || pet) && <option value="level">{pet ? "Highest level" : "Highest item level"}</option>}<option value="listings">Most listings</option></select></label>}
        </div>
        {offers.length === 0 ? <div className={styles.empty}><h3>No matching offers{!allRealms && !FOREVER && ` on ${localRealm?.label}`}</h3><p>{matchingRealms > 0 && !FOREVER ? `Matching versions are available on ${matchingRealms} other realm groups.` : "Try a different item level, upgrade track, or stat combination."}</p><div className={styles.emptyActions}>{!allRealms && !FOREVER && <button className={styles.action} onClick={() => setScope("eu")}>Search all EU realms</button>}{filterCount > 0 && <button className={styles.textButton} onClick={() => setFilters(emptyFilters)}>Reset filters</button>}</div></div>
          : <div key={listKey} className="scroll-area" role="region" aria-label="Versions" tabIndex={0}>
            <table className={`grid-table sticky-head ${styles.versions} ${slim ? "" : styles.folding}`}>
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
                const open = variant.key === openKey;
                return <Fragment key={variant.key}><tr className={open ? "bg-card-hover" : undefined}>
                  {withLevels && <td className={`num ${styles.level}`}>{variant.itemLevel ?? "–"}</td>}
                  <th scope="row" className={styles.name}>
                    <button className={`row-link ${styles.version}`} aria-label={`View listings for ${label}, from ${formatPrice(cheapest.minBuyout)}`} aria-expanded={open} onClick={() => setOpened(open ? null : variant.key)}>
                      <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true" className={styles.chevron}><path d="m4 2 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg><VersionText item={item} variant={variant} plain={plain(variant)} /></button>
                    {withStats && <span className={styles.narrow}>{shortStats(variant) || "–"}</span>}
                  </th>
                  {withStats && <td className={styles.wide}>{shortStats(variant) || "–"}</td>}
                  <td className="num"><span className="font-semibold"><Money value={cheapest.minBuyout} /></span><span className={styles.narrow}>{allRealms && !FOREVER ? realmLabel : counted(listings, "listing")}</span></td>
                  {withSales && <><td className="num"><Money value={variant.sales?.price} /></td><td className="num">{variant.sales?.sellRate == null ? "–" : sellRateText(variant.sales.sellRate)}</td></>}
                  {!FOREVER && <td className={allRealms ? styles.wide : `num text-muted ${styles.wide}`} title={allRealms ? realm?.fullLabel : undefined}>{allRealms ? realmLabel : variant.realms.length}</td>}
                  <td className={`num text-muted ${styles.wide}`}>{listings.toLocaleString("en-GB")}</td>
                </tr>
                {open && <tr className={styles.opened}><td colSpan={columnCount}>
                  <VersionListings key={cheapest.connectedRealmId} item={item} variant={variant} plain={plain(variant)} initialRealmId={cheapest.connectedRealmId} realms={realmState.options} />
                </td></tr>}</Fragment>;
              })}</tbody>
            </table>
          </div>}
      </div>
    </div>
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

const TIME_LEFT: Record<string, string> = { SHORT: "< 30 min", MEDIUM: "30 min to 2 h", LONG: "2 to 12 h", VERY_LONG: "> 12 h" };

/** What opens under a version: its auctions, on retail for any realm that sells it. */
function VersionListings({ item, variant, plain, initialRealmId, realms }: { item: Item; variant: GearVariant; plain: boolean; initialRealmId: number; realms: RealmOption[] }) {
  const [realmId, setRealmId] = useState(initialRealmId);
  const { value: starred } = ownRealms.use();
  const own = (id: number) => Number(starred.includes(id));
  const quotes = variant.realms.toSorted((a, b) => own(b.connectedRealmId) - own(a.connectedRealmId) || a.minBuyout - b.minBuyout || a.connectedRealmId - b.connectedRealmId);
  return <div className={styles.listings}>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {quotes.length > 1 && <label className="flex min-w-0 items-center gap-2 text-xs text-muted">Realm
        <select className="control h-7 px-2 text-xs" value={realmId} onChange={(event) => setRealmId(Number(event.target.value))}>{quotes.map((quote) =>
          <option key={quote.connectedRealmId} value={quote.connectedRealmId}>{own(quote.connectedRealmId) ? "★ " : ""}{realms.find((realm) => realm.id === quote.connectedRealmId)?.label ?? `Realm ${quote.connectedRealmId}`}: {formatPrice(quote.minBuyout)}</option>)}</select>
      </label>}
      {variant.detailsIncomplete && !plain && <span className="text-xs text-muted">Some stats are unknown.</span>}
      <a className="ml-auto inline-flex min-h-7 items-center text-xs text-accent hover:underline pointer-coarse:min-h-11" href={variant.wowhead.url} data-wowhead={variant.wowhead.tooltip} target="_blank" rel="noopener noreferrer">This version on Wowhead</a>
    </div>
    <Auctions key={realmId} item={item} variant={variant} realmId={realmId} />
  </div>;
}

/** Every auction of one version on one realm. */
function Auctions({ item, variant, realmId }: { item: Item; variant: GearVariant; realmId: number }) {
  const [pages, setPages] = useState<GearListingsResponse[]>([]);
  const [wanted, setWanted] = useState(1);
  const [failed, setFailed] = useState(false);
  const loaded = pages.length;
  const data = pages.at(-1);
  // Listings can move between pages when prices refresh while the list is open.
  const listings = [...new Map(pages.flatMap((page) => page.listings).map((listing) => [listing.id, listing])).values()];
  const stacks = listings.some((listing) => listing.quantity > 1);

  useEffect(() => {
    if (failed || loaded >= wanted) return;
    let active = true;
    fetchGearListings(item.id, realmId, variant.key, loaded + 1).then((page) => { if (active) setPages((pages) => [...pages, page]); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [item.id, realmId, variant.key, loaded, wanted, failed]);

  const failure = failed && <div role="alert" className="flex items-center justify-center gap-3 py-3 text-muted">These listings did not load.<button type="button" className="button" onClick={() => setFailed(false)}>Try again</button></div>;
  const note = (text: string) => <p className="py-3 text-center text-muted" role="status">{text}</p>;
  if (!data) return failure || note("Loading listings…");
  if (!data.detailsAvailable) return note("These listings show up after the next price update.");
  if (listings.length === 0) return note("These listings are gone. Reload the page for current ones.");
  return <>
    <table aria-label="Buyout listings">
      <thead><tr><th scope="col">Buyout</th>{stacks && <><th scope="col">Quantity</th><th scope="col">Each</th></>}<th scope="col">Time left</th></tr></thead>
      <tbody>{listings.map((listing) => <tr key={listing.id}>
        <td className="font-medium"><Money value={listing.buyout} /></td>
        {stacks && <><td>{listing.quantity.toLocaleString("en-GB")}</td><td><Money value={Math.round(listing.buyout / listing.quantity)} /></td></>}
        <td className="text-muted">{TIME_LEFT[listing.timeLeft ?? ""] ?? "Unknown"}</td>
      </tr>)}</tbody>
    </table>
    {failure || (loaded < data.totalPages && <MoreListings key={loaded} onReached={() => setWanted(loaded + 1)} />)}
  </>;
}
