import { FOREVER } from "./game";

const SCOPE = FOREVER ? "" : " Covers all EU realms.";
export const SOLD_TIP = `Estimated from listings that disappear before their time runs out.${SCOPE}`;
export const SELL_RATE_TIP = `Of the units that left the auction house in the last two weeks, the share that sold. The rest expired or were cancelled.${SCOPE}`;
export const SELLS_IN_TIP = "Average time from posting to sale.";

export const sellRateText = (value: number) => `${Math.round(value * 100)}%`;

/** Rare items sell less than once a day, which a whole number would hide. */
export const soldText = (value: number) => value > 0 && value < 0.1 ? "<0.1" : value.toLocaleString("en-GB", { maximumFractionDigits: value < 10 ? 1 : 0 });

export const hoursText = (hours: number) => hours < 1 ? "<1 h" : `${Math.round(hours)} h`;
