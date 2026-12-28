import { median, type MarketAnalytics } from "./market-analytics";
import { serverHourOfWeek, weekdayOf } from "./server-time";

const HOURS = 24;
const HOUR_DAYS = 28;
const WEEKDAY_DAYS = 84;
const MIN_WEEKS = 4;
/** Smaller differences vanish in everyday noise. */
const MIN_GAP = 0.04;

export interface Habit {
  /** Server hour, or weekday counted from Monday. */
  low: number;
  high: number;
  /** How much dearer the high time usually is, as a fraction. */
  gap: number;
}

type Cell = { cycle: number; slot: number; value: number };

/**
 * Finds the cheapest and dearest slot, and keeps them only when both hold in
 * every other cycle too: a pattern found in odd days must show in even ones.
 * The gap is what the other half showed, so luck does not inflate it.
 */
export function steadyHabit(cells: readonly Cell[], slots: number): Habit | null {
  const profile = (use: (cycle: number) => boolean) => {
    const values = Array.from({ length: slots }, (): number[] => []);
    for (const { cycle, slot, value } of cells) if (use(cycle) && Number.isFinite(value)) values[slot]!.push(value);
    return values.map(median);
  };
  const halves = [profile((cycle) => cycle % 2 === 0), profile((cycle) => cycle % 2 !== 0)] as const;
  if (halves.flat().some((value) => !Number.isFinite(value))) return null;
  const extremes = (values: number[]) => [values.indexOf(Math.min(...values)), values.indexOf(Math.max(...values))] as const;
  const gaps = halves.map((half, i) => {
    const [low, high] = extremes(half);
    return halves[1 - i]![high]! - halves[1 - i]![low]!;
  });
  const gap = Math.expm1((gaps[0]! + gaps[1]!) / 2);
  if (Math.expm1(Math.min(...gaps)) < MIN_GAP) return null;
  const [low, high] = extremes(profile(() => true));
  return { low, high, gap };
}

const logOf = (price: number | undefined) => (price && price > 0 ? Math.log(price) : NaN);
const average = (values: number[]) => {
  const known = values.filter(Number.isFinite);
  return known.length >= values.length / 2 ? known.reduce((sum, value) => sum + value, 0) / known.length : NaN;
};

/** Times at which one commodity was cheap and dear week after week. Null where it follows no pattern. */
export function itemHabits(analytics: MarketAnalytics, itemId: number): { hour: Habit | null; weekday: Habit | null } {
  if (!analytics.stats.get(itemId)?.steady) return { hour: null, weekday: null };
  const complete = analytics.days.slice(0, -1);
  const daily = analytics.daily.get(itemId);
  const prices = daily ? Array.from(daily.subarray(0, complete.length), logOf) : [];
  const from = Math.max(3, complete.length - WEEKDAY_DAYS);
  const weekdays = prices.flatMap((price, i): Cell[] => i < from || i + 3 >= prices.length ? [] : [{
    cycle: Math.floor((prices.length - 1 - i) / 7), slot: weekdayOf(complete[i]!), value: price - average(prices.slice(i - 3, i + 4)),
  }]);

  const recent = new Set(complete.slice(-HOUR_DAYS));
  const hours: Cell[] = [];
  let days = 0;
  for (const day of analytics.commodityDays) {
    if (!recent.has(day.day) || !day.hourlyPrice.length) continue;
    const row = day.hourlyIds.indexOf(itemId);
    if (row < 0) continue;
    const values = Array.from(day.hourlyPrice.subarray(row * HOURS, (row + 1) * HOURS), logOf);
    const middle = average(values);
    const midnight = Date.parse(`${day.day}T00:00:00Z`);
    values.forEach((value, hour) => hours.push({ cycle: days, slot: serverHourOfWeek(new Date(midnight + hour * 3_600_000)) % HOURS, value: value - middle }));
    days++;
  }
  return {
    hour: days >= 2 * 7 ? steadyHabit(hours, HOURS) : null,
    weekday: weekdays.length >= MIN_WEEKS * 7 ? steadyHabit(weekdays, 7) : null,
  };
}
