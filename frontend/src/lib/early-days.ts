/** Usual prices need this many days, so nothing can be compared with them before that. */
export const DAYS_NEEDED = 6;

export const earlyText = (days: number) => `Only ${days} ${days === 1 ? "day" : "days"} of prices so far. This needs about a week.`;
