"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import ItemIcon from "@/components/ItemIcon";
import { Rank } from "@/components/ItemLink";
import Money from "@/components/Money";
import Segmented from "@/components/Segmented";
import WatchButton from "@/components/WatchButton";
import { fetchItemInsights, type Item } from "@/lib/api";
import { FOREVER, wowheadTooltip, wowheadUrl } from "@/lib/game";
import { updateHistoryQuery, useLinkedHistoryRealm } from "@/lib/history-view";
import { getItemQualityClass } from "@/lib/item-quality";
import { useApi } from "@/lib/use-api";
import GearMarket from "./GearMarket";
import PetMarket from "./PetMarket";
import ItemFacts from "./ItemFacts";
import ItemHistory from "./ItemHistory";
import ItemUses from "./ItemUses";
import styles from "./ItemMarket.module.css";

type View = "offers" | "history";
const PET_CAGE_ITEM_ID = 82_800;
const HIDDEN_SLOTS = new Set(["Non-equippable", "NON_EQUIP"]);
const BACK_LABELS: ReadonlyArray<readonly [path: string, label: string]> = [["/craft-plan", "craft plan"], ["/recipes/", "recipe"], ["/flipping", "flips"], ["/watchlist", "watchlist"]];

export default function ItemDetailClient({ item, backHref = "/items" }: { item: Item; backHref?: string }) {
  const hasRealmListings = item.marketType === "realm";
  const query = useSearchParams();
  const view: View = query?.get("view") === "history" ? "history" : "offers";
  const scope = query?.get("scope") === "eu" ? "eu" : "realm";
  const linked = useLinkedHistoryRealm(hasRealmListings || FOREVER);
  const { data: insights } = useApi(String(item.id), () => fetchItemInsights(item.id));
  const backLabel = BACK_LABELS.find(([path]) => backHref.startsWith(path))?.[1] ?? "market";
  function setView(next: View) {
    updateHistoryQuery({ view: next === "history" ? next : null,
      ...(linked.realm.status === "ready" ? { realm: String(linked.realm.selectedId) } : {}) });
  }

  return <div className="grid gap-3">
    <header className="panel flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
      <ItemIcon icon={item.icon} quality={item.itemQuality} size={48} />
      <div className="mr-auto min-w-0">
        <h1 className={`page-title ${getItemQualityClass(item.itemQuality)}`}>{item.name}</h1>
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
          <Link href={backHref} className="inline-flex min-h-6 items-center text-accent hover:underline pointer-coarse:min-h-11">← Back to {backLabel}</Link>
          {[item.itemSubclass ?? item.itemClass, HIDDEN_SLOTS.has(item.inventoryType ?? "") ? null : item.inventoryType].filter(Boolean).map((part) => <span key={part}>{part}</span>)}
          <span>Item {item.id}</span>
        </p>
      </div>
      {item.qualityRank != null && <nav aria-label="Crafting ranks" className="flex gap-1.5">
        <span className="button border-[#77604d] bg-[#4a3b30]" aria-current="true"><Rank value={item.qualityRank} />{insights?.stats && <Money value={insights.stats.price} />}</span>
        {insights?.ranks.map((rank) => <Link key={rank.id} href={`/items/${rank.id}?from=${encodeURIComponent(backHref)}`} aria-label={`Rank ${rank.qualityRank}`} className="button"><Rank value={rank.qualityRank} /><Money value={rank.price} /></Link>)}
      </nav>}
      <WatchButton itemId={item.id} name={item.name} labelled />
      <a className="button" href={wowheadUrl("item", item.id)} data-wowhead={wowheadTooltip("item", item.id)} target="_blank" rel="noopener noreferrer">Wowhead</a>
    </header>
    {insights && <ItemFacts insights={insights} />}
    <div className="grid gap-3 xl:has-[>aside]:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        {hasRealmListings && <div className="mb-3"><Segmented<View> label="Item view" options={[["offers", "Buyout listings"], ["history", "Price history"]]} value={view} onChange={setView} /></div>}
        {linked.pending ? <p role="status" className={styles.empty}>Loading the linked realm…</p>
          : linked.invalid ? <div className={styles.empty}><p>The realm in this link is unavailable. Pick a realm at the top to continue.</p>
            {linked.realm.status === "ready" && <button type="button" onClick={() => updateHistoryQuery({ realm: null })} className="button">Use selected realm</button>}
          </div>
          : <>
            {hasRealmListings && <div hidden={view !== "offers"}>{item.id === PET_CAGE_ITEM_ID ? <PetMarket item={item} initialScope={scope} initialPet={query?.get("pet") ?? ""} />
              : <GearMarket key={item.id} item={item} initialScope={scope} />}</div>}
            {(!hasRealmListings || view === "history") && <ItemHistory key={item.id} item={item} />}
          </>}
      </div>
      {insights && <ItemUses insights={insights} />}
    </div>
  </div>;
}
