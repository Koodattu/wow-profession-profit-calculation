"use client";

import type { ReactNode } from "react";
import GearMarket from "@/app/items/[id]/GearMarket";
import ItemHistory from "@/app/items/[id]/ItemHistory";
import ItemUses from "@/app/items/[id]/ItemUses";
import PetMarket from "@/app/items/[id]/PetMarket";
import type { Item, ItemInsights } from "@/lib/api";
import type { WowheadType } from "@/lib/game";
import { useSelectedRealm } from "@/lib/selected-realm";
import type { HistoryRange } from "@/lib/time-ranges";
import Crafting, { type Craft } from "./Crafting";
import { DetailPage } from "./Detail";
import MaterialPrices from "./MaterialPrices";
import PriceFacts from "./PriceFacts";
import WatchButton from "./WatchButton";

const PET_CAGE_ITEM_ID = 82_800;
const HIDDEN_SLOTS = new Set(["Non-equippable", "NON_EQUIP"]);

/**
 * Everything about one item, always in the same places. Left: its price, and what crafting it takes.
 * Middle: how its price and that of its materials moved. Right: what is for sale, and what it is used for.
 * Item pages and the pages of the recipes that make them both show this.
 */
export default function ItemView({ item, insights, craft, range, itemLinkQuery, card, scope = "realm", pet = "", ...frame }: {
  /** Missing for a recipe that makes no item. */
  item: Item | null;
  insights: ItemInsights | null;
  craft: Craft;
  range: HistoryRange;
  /** Keeps the way back on links to the materials. */
  itemLinkQuery: string;
  card?: ReactNode;
  scope?: "realm" | "eu";
  pet?: string;
  name: string;
  icon?: string | null;
  quality?: number | null;
  fallback?: string;
  back: { href: string; label: string };
  wowhead: readonly [WowheadType, number] | null;
}) {
  const realm = useSelectedRealm();
  const meta = item ? [...new Set([item.itemSubclass ?? item.itemClass, HIDDEN_SLOTS.has(item.inventoryType ?? "") ? null : item.inventoryType, `Item ${item.id}`].filter((part) => part != null))] : undefined;
  const { valuation: { recipe, status, historyFailed, retryHistory }, way } = craft;
  // A recipe that makes the item only by chance has no cost for one of it, so it is linked instead.
  const crafting = status !== "none" && !(recipe && !way);
  const uses = insights && { ...insights, craftedBy: insights.craftedBy.filter(({ recipeId }) => !crafting || recipe && recipeId !== recipe.recipeId) };
  const costs = way?.history.flatMap(({ time, cost }) => cost === null ? [] : [{ time, cost: cost / way.scenario.outputQuantity }]);
  // One price over every caged pet says nothing, so the pet to look at comes first.
  const caged = item?.id === PET_CAGE_ITEM_ID;
  const listed = item?.marketType === "realm" && !caged;
  const side = <>
    {listed && <GearMarket key={item.id} item={item} initialScope={scope} />}
    {uses && <ItemUses insights={uses} />}
  </>;
  const hasSide = listed || !!uses && uses.craftedBy.length + uses.usedIn.length > 0;
  return <DetailPage {...frame} meta={meta} card={<>{insights && <PriceFacts insights={insights} />}{card}</>}
    actions={item && <WatchButton itemId={item.id} name={item.name} labelled />}
    left={crafting && <Crafting craft={craft} itemLinkQuery={itemLinkQuery} />} side={hasSide && side}>
    {caged ? <PetMarket item={item} initialScope={scope} initialPet={pet} /> : item && <ItemHistory key={item.id} item={item} costs={costs} costsFailed={historyFailed} onRetryCosts={retryHistory} />}
    {way && <MaterialPrices reagents={way.scenario.cost.reagents} range={range} realmId={realm.status === "ready" ? realm.selectedId : null} itemLinkQuery={itemLinkQuery} />}
  </DetailPage>;
}
