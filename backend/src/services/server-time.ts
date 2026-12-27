// EU realms run on Central European time and reset weekly on Wednesday at 05:00.
const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "short", hour: "2-digit", hourCycle: "h23" });
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Monday 00:00 server time is slot 0, Sunday 23:00 is slot 167. */
export function serverHourOfWeek(time: Date): number {
  const values = Object.fromEntries(parts.formatToParts(time).map((part) => [part.type, part.value]));
  return WEEKDAYS.indexOf(values.weekday!) * 24 + Number(values.hour);
}

/** Monday is 0, for a UTC history day such as 2026-12-27. */
export function weekdayOf(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}
