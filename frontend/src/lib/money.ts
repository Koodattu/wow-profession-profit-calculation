type Coin = [amount: number, unit: "g" | "s" | "c"];

/** Splits copper into at most two coins. Unless exact, silver is dropped from a thousand gold up, where it no longer matters. */
export function coins(copper: number, exact = false): Coin[] {
  const total = Math.round(Math.abs(copper));
  const gold = Math.floor(total / 10_000);
  const silver = Math.floor((total % 10_000) / 100);
  const rest = total % 100;
  if (gold > 0) return silver && (exact || gold < 1_000) ? [[gold, "g"], [silver, "s"]] : [[gold, "g"]];
  if (silver > 0) return rest ? [[silver, "s"], [rest, "c"]] : [[silver, "s"]];
  return [[rest, "c"]];
}

export const groupDigits = (value: number) => value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export function moneyText(copper: number, exact = false): string {
  return `${copper < 0 ? "−" : ""}${coins(copper, exact).map(([amount, unit]) => `${groupDigits(amount)}${unit}`).join(" ")}`;
}

/** Large totals such as gold traded per day: 1.2M, 340k. */
export function compactGold(copper: number): string {
  const gold = copper / 10_000;
  const size = Math.abs(gold);
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: size >= 10_000_000 && size < 1_000_000_000 ? 0 : 1 }).format(gold).replace("K", "k");
}

/** Every coin that a listing can carry, for auctions, tables and exports. */
export const formatPrice = (copper: number) => moneyText(copper, true);
