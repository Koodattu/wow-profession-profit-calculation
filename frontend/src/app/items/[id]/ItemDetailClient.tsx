"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { DetailPage } from "@/components/Detail";
import { Rank } from "@/components/ItemLink";
import Money from "@/components/Money";
import Segmented from "@/components/Segmented";
import WatchButton from "@/components/WatchButton";
import { fetchItemInsights, type Item } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { updateHistoryQuery, useLinkedHistoryRealm } from "@/lib/history-view";
import { useApi } from "@/lib/use-api";
import { useMedia } from "@/lib/use-media";
import GearMarket from "./GearMarket";
import PetMarket from "./PetMarket";
import ItemFacts from "./ItemFacts";
import ItemHistory from "./ItemHistory";
import ItemUses from "./ItemUses";
import styles from "./ItemMarket.module.css";

type View = "offers" | "history";
const PET_CAGE_ITEM_ID = 82_800;
const HIDDEN_SLOTS = new Set(["Non-equippable", "NON_EQUIP"]);
const BACK_LABELS: ReadonlyArray<readonly [path: string, label: string]> = [["/craft-plan", "Craft plan"], ["/recipes/", "Recipe"], ["/flipping", "Flips"], ["/watchlist", "Watchlist"]];

export default function ItemDetailClient({ item, backHref = "/items" }: { item: Item; backHref?: string }) {
  const hasRealmListings = item.marketType === "realm";
  const query = useSearchParams();
  const view: View = query?.get("view") === "history" ? "history" : "offers";
  const scope = query?.get("scope") === "eu" ? "eu" : "realm";
  const linked = useLinkedHistoryRealm(hasRealmListings || FOREVER);
  const { data: insights } = useApi(String(item.id), () => fetchItemInsights(item.id));
  // Caged pets are thousands of versions, so their joint history stays apart from the listings.
  const caged = item.id === PET_CAGE_ITEM_ID;
  const both = useMedia("(min-width: 80rem)") && hasRealmListings && !caged;
  const uses = insights && insights.craftedBy.length + insights.usedIn.length > 0 ? <ItemUses insights={insights} /> : null;
  const backLabel = BACK_LABELS.find(([path]) => backHref.startsWith(path))?.[1] ?? "Market";
  function setView(next: View) {
    updateHistoryQuery({ view: next === "history" ? next : null,
      ...(linked.realm.status === "ready" ? { realm: String(linked.realm.selectedId) } : {}) });
  }

  const kind = [item.itemSubclass ?? item.itemClass, HIDDEN_SLOTS.has(item.inventoryType ?? "") ? null : item.inventoryType].filter((part) => part != null);
  return <DetailPage name={item.name} icon={item.icon} quality={item.itemQuality} back={{ href: backHref, label: backLabel }} wowhead={["item", item.id]}
    meta={[...new Set(kind), `Item ${item.id}`]} facts={insights && <ItemFacts insights={insights} />}
    actions={<>
      {item.qualityRank != null && <nav aria-label="Crafting ranks" className="flex gap-1.5">
        <span className="button border-[#77604d] bg-[#4a3b30]" aria-current="true"><Rank value={item.qualityRank} />{insights?.stats && <Money value={insights.stats.price} />}</span>
        {insights?.ranks.map((rank) => <Link key={rank.id} href={`/items/${rank.id}?from=${encodeURIComponent(backHref)}`} aria-label={`Rank ${rank.qualityRank}`} className="button"><Rank value={rank.qualityRank} /><Money value={rank.price} /></Link>)}
      </nav>}
      <WatchButton itemId={item.id} name={item.name} labelled />
    </>}>
    {linked.pending ? <p role="status" className={styles.empty}>Loading the linked realm…</p>
      : linked.invalid ? <div className={styles.empty}><p>The realm in this link is unavailable. Pick a realm at the top to continue.</p>
        {linked.realm.status === "ready" && <button type="button" onClick={() => updateHistoryQuery({ realm: null })} className="button">Use selected realm</button>}
      </div>
      : <>
        {hasRealmListings && <div className="detail-side">
          {!both && <div><Segmented<View> label="Item view" options={[["offers", "Buyout listings"], ["history", "Price history"]]} value={view} onChange={setView} /></div>}
          <div hidden={!both && view !== "offers"}>{caged ? <PetMarket item={item} initialScope={scope} initialPet={query?.get("pet") ?? ""} />
            : <GearMarket key={item.id} item={item} initialScope={scope} spacious={both} />}</div>
          {both && uses}
        </div>}
        {!hasRealmListings && uses && <div className="detail-side max-xl:order-1">{uses}</div>}
        {(!hasRealmListings || view === "history" || both) && <ItemHistory key={item.id} item={item} />}
        {hasRealmListings && !both && uses && <div>{uses}</div>}
      </>}
  </DetailPage>;
}
