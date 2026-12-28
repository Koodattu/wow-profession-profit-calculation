"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCraft } from "@/components/Crafting";
import { Rank } from "@/components/ItemLink";
import ItemView from "@/components/ItemView";
import Money from "@/components/Money";
import { fetchItemInsights, type Item } from "@/lib/api";
import { FOREVER, marketRegion } from "@/lib/game";
import PetMarket from "./PetMarket";
import { updateHistoryQuery, useHistoryRange, useLinkedHistoryRealm } from "@/lib/history-view";
import { useApi } from "@/lib/use-api";

const PET_CAGE_ITEM_ID = 82_800;
const BACK_LABELS: ReadonlyArray<readonly [path: string, label: string]> = [["/craft-plan", "Craft plan"], ["/recipes/", "Recipe"], ["/flipping", "Flips"], ["/watchlist", "Watchlist"]];

export default function ItemDetailClient(props: { item: Item; backHref?: string }) {
  const { marketType, isCraftedOutput } = props.item;
  const linked = useLinkedHistoryRealm(marketType === "realm" || isCraftedOutput || FOREVER);
  if (linked.pending) return <p role="status" className="text-muted">Loading the linked realm…</p>;
  if (linked.invalid) return <div className="text-muted"><p>The realm in this link is unavailable. Pick a realm at the top to continue.</p>
    {linked.realm.status === "ready" && <button type="button" onClick={() => updateHistoryQuery({ realm: null })} className="button mt-3">Use selected realm</button>}
  </div>;
  // One price over every caged pet says nothing, so each pet has a view of its own.
  return props.item.id === PET_CAGE_ITEM_ID ? <PetMarket {...props} back={backTo(props.backHref)} /> : <ItemDetail {...props} />;
}

const backTo = (href = "/items") => ({ href, label: BACK_LABELS.find(([path]) => href.startsWith(path))?.[1] ?? "Market" });

function ItemDetail({ item, backHref = "/items" }: { item: Item; backHref?: string }) {
  const query = useSearchParams();
  const { range } = useHistoryRange(item.marketType === "realm");
  const { data: insights } = useApi(`${marketRegion()}:${item.id}`, () => fetchItemInsights(item.id));
  const craft = useCraft(insights?.craftedBy[0]?.recipeId ?? null, range, item.id);
  return <ItemView item={item} insights={insights} craft={craft} range={range} itemLinkQuery={new URLSearchParams({ from: backHref }).toString()}
    scope={query?.get("scope") === "eu" ? "eu" : "realm"}
    name={item.name} icon={item.icon} quality={item.itemQuality} wowhead={["item", item.id]}
    back={backTo(backHref)}
    card={item.qualityRank != null && <nav aria-label="Crafting ranks" className="flex gap-2 *:flex-1 *:justify-center">
      <span className="button border-[#77604d] bg-[#4a3b30]" aria-current="true"><Rank value={item.qualityRank} />{insights?.stats && <Money value={insights.stats.price} />}</span>
      {insights?.ranks.map((rank) => <Link key={rank.id} href={`/items/${rank.id}?from=${encodeURIComponent(backHref)}`} aria-label={`Rank ${rank.qualityRank}`} className="button"><Rank value={rank.qualityRank} /><Money value={rank.price} /></Link>)}
    </nav>} />;
}
