import WowheadLink from "@/app/WowheadLink";
import type { ReagentCost } from "@/lib/api";
import ItemIcon from "./ItemIcon";

/** What a craft takes, in one line. Names join the icons when the window has room for them. */
export default function Materials({ reagents, crafts = 1, named = false }: { reagents: ReagentCost[]; crafts?: number; named?: boolean }) {
  return <span className="flex gap-4">
    {reagents.map((reagent) => <span key={reagent.slotIndex} className="flex min-w-0 items-center gap-1 text-xs text-muted">
      <WowheadLink href={`/items/${reagent.itemId}`} about={["item", reagent.itemId]} className="flex min-w-0 items-center gap-1.5 hover:underline">
        <ItemIcon icon={reagent.icon} quality={reagent.itemQuality} />
        <span className={named ? "max-[100rem]:sr-only truncate" : "sr-only"}>{reagent.itemName}</span>
      </WowheadLink>×{(reagent.quantity * crafts).toLocaleString("en-GB")}
    </span>)}
  </span>;
}
