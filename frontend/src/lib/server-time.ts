// EU realms run on Central European time and reset weekly on Wednesday at 05:00.
const ZONE = "Europe/Paris";
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
/** 7 is "07:00". */
export const hourText = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const RESET_DAY = 2;
const RESET_HOUR = 5;

const format = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Weekday (Monday is 0), hour and minute on EU realms. */
export function serverTime(time: Date): { weekday: number; hour: number; minute: number } {
  const parts = Object.fromEntries(format.formatToParts(time).map((part) => [part.type, part.value]));
  return { weekday: WEEKDAYS.indexOf(parts.weekday as (typeof WEEKDAYS)[number]), hour: Number(parts.hour), minute: Number(parts.minute) };
}

/** First weekly reset after a moment. */
export function nextReset(after: Date): Date {
  const start = Math.floor(after.getTime() / 3_600_000) * 3_600_000;
  // Stepping by the hour stays right across daylight saving changes.
  for (let hour = 1; hour <= 8 * 24; hour++) {
    const time = new Date(start + hour * 3_600_000);
    const { weekday, hour: serverHour } = serverTime(time);
    if (weekday === RESET_DAY && serverHour === RESET_HOUR) return time;
  }
  throw new Error("No weekly reset within eight days");
}

/** Every weekly reset between two moments. */
export function resetsBetween(from: number, to: number): number[] {
  const resets: number[] = [];
  let next = nextReset(new Date(from)).getTime();
  while (next <= to) {
    resets.push(next);
    next = nextReset(new Date(next)).getTime();
  }
  return resets;
}
