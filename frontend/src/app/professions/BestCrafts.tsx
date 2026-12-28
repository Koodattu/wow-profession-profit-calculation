"use client";

import { useState } from "react";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import ItemLink, { Rank } from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import { fetchBestCrafts } from "@/lib/api";
import { FOREVER } from "@/lib/game";
import { professionIcon, professionShortName } from "@/lib/game-icons";
import { selectedRealm, useSelectedRealm } from "@/lib/selected-realm";
import { SOLD_TIP, soldText } from "@/lib/sales";
import { useApi } from "@/lib/use-api";

const GOLD = 10_000;
const COST_LIMITS: ReadonlyArray<readonly [string, string]> = [["", "Any cost"], ...(FOREVER ? [["1", "Up to 1g"], ["10", "Up to 10g"]] as const : []), ["100", "Up to 100g"], ...(FOREVER ? [] : [["1000", "Up to 1k gold"], ["10000", "Up to 10k gold"]] as const)];

export default function BestCrafts() {
  const realm = useSelectedRealm();
  const realmId = realm.status === "ready" ? realm.selectedId : null;
  const crafts = useApi(realmId === null ? null : String(realmId), () => fetchBestCrafts(realmId!));
  const [sort, setSort] = useState<SortState>({ key: "rank", direction: "desc" });
  const [limit, setLimit] = useState("");
  const header = (label: string, name: string, tip?: string) => <SortHeader label={label} name={name} tip={tip} sort={sort} onSort={setSort} />;
  const affordable = crafts.data?.filter((craft) => !limit || craft.cost <= Number(limit) * GOLD);
  // The server's order already weighs profit against demand.
  const rows = affordable && (sort.key === "rank" ? affordable : sortRows(affordable, sort, (craft, key) => key === "name" ? craft.recipeName : key === "profession" ? craft.professionName : craft[key as "cost"]));
  // Usual prices and sales take days to collect in a new game.
  const known = (key: "usualProfit" | "soldPerDay" | "potential") => rows?.some((craft) => craft[key] !== null) ?? false;
  const [withUsual, withSold, withPotential] = [known("usualProfit"), known("soldPerDay"), known("potential")];
  const withListed = FOREVER && (rows?.some((craft) => craft.listed != null) ?? false);
  const full = withUsual || withSold || withPotential;
  return <section className={`panel fill-column ${full ? "" : "w-full max-w-6xl"}`}>
    <div className="panel-head">
      <h1 className="font-title mr-auto text-lg leading-none"><Hint title="Best crafts" tip={`Crafts that make a profit now. Steady sellers come first, ranked by what supplying 5% of daily sales would earn.${FOREVER ? "" : " Crafts that need concentration are compared on the profession pages."}`}>Best crafts</Hint></h1>
      <label className="flex items-center gap-2 text-xs text-muted">Materials
        <select value={limit} onChange={(event) => setLimit(event.target.value)} className="control px-2">{COST_LIMITS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </label>
      {rows && <p role="status" className="text-xs text-muted">{rows.length} {rows.length === 1 ? "recipe" : "recipes"}</p>}
    </div>
    {realm.status === "selection-required" ? <Notice>Pick your realm at the top to see what is worth crafting.</Notice>
      : realm.status === "error" ? <Notice alert retry={() => void selectedRealm.retry()}>Realms did not load.</Notice>
      : crafts.failed ? <Notice alert retry={crafts.retry}>Crafts did not load.</Notice>
      : !rows ? <Notice>Valuing recipes…</Notice>
      : rows.length === 0 ? <Notice>No recipe makes a profit with these choices.</Notice>
      : <div className={`scroll-area ${crafts.loading ? "opacity-60" : ""}`} role="region" aria-label="Best crafts" tabIndex={0}>
        <table className={`grid-table sticky-head ${full ? "min-w-[1050px]" : ""}`}>
          <thead><tr>
            <SortHeader label="Recipe" className="name-column" name="name" first="asc" numeric={false} sort={sort} onSort={setSort} />
            <SortHeader label="Profession" name="profession" first="asc" numeric={false} sort={sort} onSort={setSort} />
            {!FOREVER && <th scope="col"><Hint title="Materials" tip="Rank of the materials used.">Materials</Hint></th>}
            {header("Cost", "cost", "Cheapest listings for every material of one craft.")}
            {header("Sells for", "revenue", "Lowest current listing for what one craft makes.")}
            {header("Profit", "netProfit", "After materials and the 5% auction cut. Bonus crafts and saved materials are not counted.")}
            {header("Margin", "margin", "Profit against the cost of materials.")}
            {withListed && header("Listed", "listed", "Units already for sale that yours would compete with.")}
            {withUsual && header("Usual profit", "usualProfit", "Profit if the item sold at its usual price instead of the current one.")}
            {withSold && header("Sold a day", "soldPerDay", `${SOLD_TIP} ${FOREVER ? "Known after about a week of prices." : "Empty means the item is sold per realm, where this is not known."}`)}
            {withPotential && header("Potential a day", "potential", "Profit from supplying 5% of the units sold a day.")}
          </tr></thead>
          <tbody>{rows.map((craft) => <tr key={craft.recipeId}>
            <td className="max-w-96 min-w-64"><ItemLink item={{ ...craft.item, name: craft.recipeName, qualityRank: craft.hasRanks ? craft.item.qualityRank : null }} href={`/recipes/${craft.recipeId}`}>
              {craft.outputQuantity > 1 && <span className="text-xs text-muted">×{craft.outputQuantity}</span>}</ItemLink></td>
            <td><span className="flex items-center gap-2 text-muted"><ItemIcon icon={professionIcon(craft.professionName)} size={18} />{professionShortName(craft.professionName)}</span></td>
            {!FOREVER && <td>{craft.hasRanks && <Rank value={craft.reagentRank} />}</td>}
            <td className="num"><Money value={craft.cost} /></td><td className="num"><Money value={craft.revenue} /></td>
            <td className="num font-medium"><Money value={craft.netProfit} signed /></td><td className="num">{Math.round(craft.margin * 100).toLocaleString("en-GB")}%</td>
            {withListed && <td className="num">{craft.listed?.toLocaleString("en-GB") ?? <span className="text-muted">–</span>}</td>}
            {withUsual && <td className="num"><Money value={craft.usualProfit} signed /></td>}
            {withSold && <td className="num">{craft.soldPerDay === null ? <span className="text-muted">–</span> : soldText(craft.soldPerDay)}</td>}
            {withPotential && <td className="num"><Money value={craft.potential} signed /></td>}
          </tr>)}</tbody>
        </table>
      </div>}
  </section>;
}
