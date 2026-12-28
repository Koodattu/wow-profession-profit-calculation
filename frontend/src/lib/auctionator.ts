export interface ShoppingItem { name: string; qualityRank?: number | null; quantity: number }

const FIELDS = 14;
const [TIER, QUANTITY] = [11, 13];

/** A shopping list as the Auctionator addon imports it: the list's name, then one search term per item. */
export function auctionatorList(listName: string, items: readonly ShoppingItem[]): string {
  return [listName, ...items.map(({ name, qualityRank, quantity }) => {
    const fields = Array<string>(FIELDS).fill("");
    fields[0] = `"${name}"`;
    if (qualityRank) fields[TIER] = String(qualityRank);
    fields[QUANTITY] = String(quantity);
    return fields.join(";");
  })].join("^");
}
