/** Usual prices need this many days, so nothing can be compared with them before that. */
export const DAYS_NEEDED = 6;

/** For a page where several panels wait for the same thing. */
export const earlyMarketText = (days: number) => `Only ${days} ${days === 1 ? "day" : "days"} of prices so far. Price changes and flips show up here after about a week.`;

export const earlyText = (days: number, needed = "a week") => `Only ${days} ${days === 1 ? "day" : "days"} of prices so far. This needs about ${needed}.`;
