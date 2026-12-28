"use client";

import { fetchHousePrices } from "@/lib/api";
import { marketRegion } from "@/lib/game";
import { SOLD_TIP, soldText } from "@/lib/sales";
import { useApi } from "@/lib/use-api";
import Hint from "./Hint";
import Money from "./Money";
import Panel, { Notice } from "./Panel";

/** One item in all four WoW Forever auction houses. */
export default function HousePrices({ itemId }: { itemId: number }) {
  const { data, failed, retry } = useApi(String(itemId), () => fetchHousePrices(itemId));
  const here = marketRegion();
  return <Panel title="Auction houses">
    {failed ? <Notice alert retry={retry}>The other auction houses did not load.</Notice> : !data ? <Notice>Loading prices…</Notice>
      : <table className="grid-table" aria-label="Prices in every auction house">
        <thead><tr><th scope="col">House</th><th scope="col" className="num">Price</th><th scope="col" className="num">Listed</th><th scope="col" className="num"><Hint title="Sold a day" tip={SOLD_TIP}>Sold a day</Hint></th></tr></thead>
        <tbody>{data.map(({ id, name, price, quantity, soldPerDay }) => <tr key={id} className={id === here ? "bg-card-hover font-semibold" : undefined} aria-current={id === here ? "true" : undefined}>
          <th scope="row" className="font-[inherit]">{name}</th>
          <td className="num">{price === null ? <span className="text-muted">Not listed</span> : <Money value={price} />}</td>
          <td className="num">{quantity > 0 ? Math.round(quantity).toLocaleString("en-GB") : <span className="text-muted">–</span>}</td>
          <td className="num">{soldPerDay === null ? <span className="text-muted">–</span> : soldText(soldPerDay)}</td>
        </tr>)}</tbody>
      </table>}
  </Panel>;
}
