"use client";

import { useState, type ReactNode } from "react";
import { fetchDepths } from "@/lib/api";
import { buyOrder } from "@/lib/depth";
import { marketRegion } from "@/lib/game";
import { useApi } from "@/lib/use-api";
import Hint from "./Hint";
import Money from "./Money";
import Panel, { Notice } from "./Panel";

const AMOUNTS = [10, 100, 1_000, 10_000];
const MAX_AMOUNT = 1_000_000;
const whole = (value: number) => value.toLocaleString("en-GB");

/** What several units of a commodity really cost, listing by listing. */
export default function BulkPrices({ itemId, vendorPrice }: { itemId: number; vendorPrice: number | null }) {
  const { data, failed, retry } = useApi(`${marketRegion()}:${itemId}`, () => fetchDepths([itemId]));
  const [wanted, setWanted] = useState("");
  const depth = data?.items[itemId];
  const custom = Number(wanted);
  const valid = Number.isInteger(custom) && custom > 0 && custom <= MAX_AMOUNT;
  const amounts = depth ? AMOUNTS.filter((amount, index) => index === 0 || amount <= depth.listed) : [];
  return <Panel title={<Hint title="Buying several" tip="The cheapest listings are bought first, so a larger order costs more for each.">Buying several</Hint>}>
    {failed ? <Notice alert retry={retry}>Listings did not load.</Notice> : !data ? <Notice>Loading listings…</Notice> : !depth ? <Notice>Nobody lists this right now.</Notice>
      : <table className="grid-table" aria-label="Price by amount">
        <thead><tr><th scope="col" className="num">Units</th><th scope="col" className="num">Each</th><th scope="col" className="num">Total</th></tr></thead>
        <tbody>
          {amounts.map((amount) => <OrderRow key={amount} label={<th scope="row" className="num font-normal">{whole(amount)}</th>} order={buyOrder(depth, amount, vendorPrice)} wanted={amount} />)}
          <OrderRow label={<th scope="row" className="num"><input type="number" min={1} max={MAX_AMOUNT} step={1} inputMode="numeric" value={wanted} placeholder="Amount" aria-label="Units to buy" aria-invalid={wanted !== "" && !valid}
            onChange={(event) => setWanted(event.target.value)} className="control h-7 w-24 px-2 text-right pointer-coarse:h-11" /></th>} order={valid ? buyOrder(depth, custom, vendorPrice) : null} wanted={custom} />
        </tbody>
      </table>}
  </Panel>;
}

function OrderRow({ label, order, wanted }: { label: ReactNode; order: ReturnType<typeof buyOrder> | null; wanted: number }) {
  if (order && order.units < wanted) return <tr>{label}<td colSpan={2} className="num text-muted">The cheapest {whole(order.units)} cost <Money value={order.total} /></td></tr>;
  return <tr>{label}<td className="num font-medium">{order && <Money value={Math.round(order.total / order.units)} />}</td><td className="num">{order && <Money value={order.total} />}</td></tr>;
}
