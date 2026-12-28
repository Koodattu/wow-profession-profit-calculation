import type { Depth } from "./api";

export interface Order {
  /** Units that can be bought, fewer than wanted when not enough are listed. */
  units: number;
  total: number;
  /** Price of the dearest unit in the order. */
  highest: number;
}

/** Buys the cheapest listings first. A vendor's price is a ceiling with no end of stock. */
export function buyOrder({ levels }: Pick<Depth, "levels">, wanted: number, vendorPrice: number | null = null): Order {
  const order: Order = { units: 0, total: 0, highest: 0 };
  const take = (price: number, units: number) => {
    const bought = Math.min(units, wanted - order.units);
    if (bought <= 0) return;
    order.units += bought;
    order.total += bought * price;
    order.highest = price;
  };
  for (const [price, units] of levels) {
    if (vendorPrice !== null && price >= vendorPrice) break;
    take(price, units);
  }
  if (vendorPrice !== null) take(vendorPrice, Infinity);
  return order;
}
