import type { ItemStats, ItemSummary } from "@/lib/api";

export const summary = (id: number, name: string): ItemSummary => ({ id, name, itemQuality: 1, qualityRank: null, icon: null });
export const stats = (itemId: number, values: Partial<ItemStats> = {}): ItemStats => ({
  itemId, market: "commodity", price: 10000, quantity: 100, numAuctions: 5, typical: 10000, typical30: 10000, change1d: 0, change7d: 0, change30d: 0, change90d: 0,
  deviation: 0, low30: 9000, high30: 12000, supplyChange: 0, movedPerDay: 50, turnover: 500000, steady: true, spark: [1, 2, 3], ...values,
});
