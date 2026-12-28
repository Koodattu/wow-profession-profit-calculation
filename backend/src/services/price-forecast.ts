import { median } from "./market-analytics";
import { AUCTION_CUT } from "./profit-policy";

// Where a price goes next depends mostly on how far it is from its usual level.
// Hours and weekdays matter less than past prices make it look: schedules picked
// from an item's own best hours of the week lost money more often than not on the
// later weeks of 2026 they were tried on. So the weight of each is learned from the market as it is now.

export const SLOT_HOURS = 3;
const DAY = 24 / SLOT_HOURS;
export const WEEK = 7 * DAY;
/** Slots ahead at which a price is forecast: every six hours of the coming week, so some fall on each evening. */
export const AHEAD = Array.from({ length: WEEK / 2 }, (_, i) => 2 * (i + 1));
/** Slots ahead that weights are learned for. Those between are blended. */
const HORIZONS = [2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56] as const;
const LOOKBACK = 2 * WEEK;
/** Days of prices before an item has a usual level. */
const MIN_DAYS = 7;
const MIN_SLOTS = MIN_DAYS * DAY;
/** A listing at a tenth of the usual price is a mistake, not a market to learn from. */
const MAX_GAP = 1.2;
const MAX_MOVE = 0.6;
const FEATURES = 6;
/** Weights learned from 134 days of retail prices. They count like this many observations until a market has its own. */
const PRIOR = 4_000;
const PRIOR_REVERSION = [0.1, 0.12, 0.05, 0.05];

export interface PriceSeries {
  itemId: number;
  /** Logarithm of the lowest price in each slot, oldest first. NaN when unknown. */
  prices: Float64Array;
  /** Items of one group share a weekly rhythm. */
  group: string;
}

/** Share of forecasts of about this return that ended in a profit, on days they were not learned from. */
export interface ForecastRecord { from: number; to: number; cases: number; rate: number }

export interface PriceForecast {
  itemId: number;
  /** Logarithm of the expected change at each of `AHEAD`. */
  changes: number[];
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

function percentile(values: Float64Array, share: number): number {
  return values.length ? values[Math.floor((values.length - 1) * share)]! : NaN;
}

/** Usual price of the last two weeks and one week, the cheap end of its range, and the last day's price. */
function levels(prices: Float64Array): Float64Array[] {
  const result = Array.from({ length: 4 }, () => new Float64Array(prices.length).fill(NaN));
  for (let t = MIN_SLOTS; t < prices.length; t++) {
    const known = (slots: number) => prices.subarray(Math.max(0, t - slots), t).filter((value) => !Number.isNaN(value)).sort();
    const long = known(LOOKBACK);
    if (long.length < MIN_SLOTS / 2) continue;
    const week = known(WEEK);
    const day = known(DAY);
    result[0]![t] = percentile(long, 0.5);
    result[1]![t] = week.length ? percentile(week, 0.5) : result[0]![t]!;
    result[2]![t] = percentile(long, 0.25);
    result[3]![t] = day.length ? percentile(day, 0.5) : result[1]![t]!;
  }
  return result;
}

/** Each slot against the week around it. */
function deviations(prices: Float64Array): Float64Array {
  const sums = new Float64Array(prices.length + 1);
  const counts = new Int32Array(prices.length + 1);
  prices.forEach((price, i) => {
    const known = !Number.isNaN(price);
    sums[i + 1] = sums[i]! + (known ? price : 0);
    counts[i + 1] = counts[i]! + Number(known);
  });
  return prices.map((price, i) => {
    const from = Math.max(0, i - WEEK / 2);
    const to = Math.min(prices.length, i + WEEK / 2);
    const count = counts[to]! - counts[from]!;
    return to - from < WEEK / 2 + DAY || count < DAY ? NaN : clamp(price - (sums[to]! - sums[from]!) / count, 0.5);
  });
}

interface Rhythm { week: Float64Array; day: Float64Array }

/** The shared weekly rhythm of every group and the daily one of every item, from some of the slots. */
function rhythms(series: readonly PriceSeries[], relative: readonly Float64Array[], firstSlot: number, use: (slot: number) => boolean): Rhythm[] {
  const groups = new Map<string, { sum: Float64Array; count: Int32Array }>();
  const days = series.map(({ group }, item) => {
    let shared = groups.get(group);
    if (!shared) groups.set(group, shared = { sum: new Float64Array(WEEK), count: new Int32Array(WEEK) });
    const sum = new Float64Array(DAY);
    const count = new Int32Array(DAY);
    relative[item]!.forEach((value, slot) => {
      if (Number.isNaN(value) || !use(slot)) return;
      const ofWeek = (firstSlot + slot) % WEEK;
      shared.sum[ofWeek]! += value;
      shared.count[ofWeek]!++;
      sum[ofWeek % DAY]! += value;
      count[ofWeek % DAY]!++;
    });
    return sum.map((value, slot) => (count[slot] ? value / count[slot]! : 0));
  });
  const weeks = new Map([...groups].map(([group, { sum, count }]) => [group, sum.map((value, slot) => (count[slot] ? value / count[slot]! : 0))]));
  return series.map(({ group }, item) => ({ week: weeks.get(group)!, day: days[item]! }));
}

/** Solves `matrix · x = vector` for a small symmetric matrix. */
function solve(matrix: number[][], vector: number[]): number[] {
  const rows = matrix.map((row, i) => [...row, vector[i]!]);
  for (let column = 0; column < rows.length; column++) {
    const pivot = rows.reduce((best, row, i) => (i >= column && Math.abs(row[column]!) > Math.abs(rows[best]![column]!) ? i : best), column);
    [rows[column], rows[pivot]] = [rows[pivot]!, rows[column]!];
    for (let i = 0; i < rows.length; i++) {
      if (i === column) continue;
      const factor = rows[i]![column]! / rows[column]![column]!;
      for (let k = column; k <= rows.length; k++) rows[i]![k]! -= factor * rows[column]![k]!;
    }
  }
  return rows.map((row, i) => row[rows.length]! / row[i]!);
}

/** Sums from which the weights of one horizon follow. The last feature is a constant. */
class Fit {
  private readonly products = Array.from({ length: FEATURES + 1 }, () => new Array<number>(FEATURES + 1).fill(0));
  private readonly targets = new Array<number>(FEATURES + 1).fill(0);
  private count = 0;

  add(features: Float64Array, target: number) {
    this.count++;
    for (let i = 0; i <= FEATURES; i++) {
      const value = i < FEATURES ? features[i]! : 1;
      this.targets[i]! += value * target;
      for (let j = 0; j <= FEATURES; j++) this.products[i]![j]! += value * (j < FEATURES ? features[j]! : 1);
    }
  }

  /** Until there is enough to learn from, weights stay near what retail prices taught. */
  weights(horizon: number): number[] {
    const reach = Math.min(1, 0.4 + 0.6 * horizon / 24);
    const matrix = this.products.map((row) => [...row]);
    const vector = [...this.targets];
    for (let i = 0; i <= FEATURES; i++) {
      // A typical squared feature is about 0.02, so this weighs like PRIOR observations.
      const strength = PRIOR * 0.02 * (i === FEATURES ? 5 : 1);
      matrix[i]![i]! += strength;
      vector[i]! += strength * (PRIOR_REVERSION[i] ?? 0) * reach;
    }
    return solve(matrix, vector);
  }
}

const BANDS = [0.03, 0.06, 0.1, 0.15, 0.25, Infinity];
const MIN_CASES = 100;
/** On later weeks, bands lay about half as far from the average success rate as their own record said. */
const RECORD_KEPT = 0.5;

/**
 * Forecasts every series from its last slot. `firstSlot` is the slot of the week, counted from Monday, the series start at.
 *
 * Rhythms and weights that a forecast is judged by never come from the same half of the record.
 */
export function forecastPrices(series: readonly PriceSeries[], firstSlot: number): { forecasts: PriceForecast[]; record: ForecastRecord[] } {
  const slots = series[0]?.prices.length ?? 0;
  const last = slots - 1;
  if (slots <= MIN_SLOTS) return { forecasts: [], record: [] };
  const level = series.map(({ prices }) => levels(prices));
  const relative = series.map(({ prices }) => deviations(prices));
  // Whole weeks alternate, so each half has every weekday once there are two weeks.
  const halfOf = (slot: number) => Math.floor((last - slot) / WEEK) % 2;
  const other = [0, 1].map((half) => rhythms(series, relative, firstSlot, (slot) => halfOf(slot) !== half));
  const all = rhythms(series, relative, firstSlot, () => true);

  const features = new Float64Array(FEATURES);
  const read = (item: number, slot: number, horizon: number, rhythm: Rhythm): boolean => {
    const price = series[item]!.prices[slot]!;
    for (let i = 0; i < 4; i++) features[i] = level[item]![i]![slot]! - price;
    const from = (firstSlot + slot) % WEEK;
    const to = (from + horizon) % WEEK;
    features[4] = rhythm.week[to]! - rhythm.week[from]!;
    features[5] = rhythm.day[to % DAY]! - rhythm.day[from % DAY]!;
    return Math.abs(features[0]!) < MAX_GAP;
  };

  const fits = HORIZONS.map(() => [new Fit(), new Fit(), new Fit()] as const);
  // Neighbouring slots say nearly the same, so a large market is read in steps.
  const step = Math.ceil(series.length / 300);
  HORIZONS.forEach((horizon, h) => {
    for (let item = 0; item < series.length; item++) {
      const { prices } = series[item]!;
      for (let slot = MIN_SLOTS + item % step; slot + horizon < slots; slot += step) {
        const move = prices[slot + horizon]! - prices[slot]!;
        const half = halfOf(slot);
        if (Number.isNaN(move) || !read(item, slot, horizon, other[half]![item]!)) continue;
        fits[h]![half]!.add(features, clamp(move, MAX_MOVE));
        fits[h]![2]!.add(features, clamp(move, MAX_MOVE));
      }
    }
  });

  // Each half is forecast with the weights and rhythms of the other one.
  const crossed = fits.map(([first, second], h) => [second.weights(HORIZONS[h]!), first.weights(HORIZONS[h]!)]);
  const expected = (weights: number[]) => weights.reduce((sum, weight, i) => sum + weight * (i < FEATURES ? features[i]! : 1), 0);
  const record = BANDS.slice(0, -1).map((from, i) => ({ from, to: BANDS[i + 1]!, cases: 0, wins: 0 }));
  const cut = Math.log(1 - AUCTION_CUT);
  for (let item = 0; item < series.length; item++) {
    const { prices } = series[item]!;
    for (let slot = MIN_SLOTS + item % step; slot + HORIZONS[0] < slots; slot += step) {
      const half = halfOf(slot);
      let best = -Infinity;
      let outcome = NaN;
      HORIZONS.forEach((horizon, h) => {
        const move = (prices[slot + horizon] ?? NaN) - prices[slot]!;
        if (Number.isNaN(move) || !read(item, slot, horizon, other[half]![item]!)) return;
        const change = expected(crossed[h]![half]!);
        if (change > best) [best, outcome] = [change, move];
      });
      const band = record.find(({ from, to }) => Math.expm1(best + cut) >= from && Math.expm1(best + cut) < to);
      if (!band) continue;
      band.cases++;
      band.wins += Number(outcome + cut > 0);
    }
  }

  const learned = fits.map((fit, h) => fit[2].weights(HORIZONS[h]!));
  const weights = AHEAD.map((slots) => {
    const h = HORIZONS.findIndex((horizon) => horizon >= slots);
    const share = HORIZONS[h] === slots ? 1 : (slots - HORIZONS[h - 1]!) / (HORIZONS[h]! - HORIZONS[h - 1]!);
    return learned[h]!.map((weight, i) => (share === 1 ? weight : weight * share + learned[h - 1]![i]! * (1 - share)));
  });
  const forecasts = series.flatMap(({ itemId }, item) => {
    const changes = AHEAD.map((slots, i) => (read(item, last, slots, all[item]!) ? expected(weights[i]!) : NaN));
    return changes.some(Number.isNaN) ? [] : [{ itemId, changes }];
  });
  const known = record.filter(({ cases }) => cases >= MIN_CASES);
  const usual = known.reduce((sum, { wins }) => sum + wins, 0) / known.reduce((sum, { cases }) => sum + cases, 0);
  return { forecasts, record: known.map(({ wins, ...band }) => ({ ...band, rate: usual + (wins / band.cases - usual) * RECORD_KEPT })) };
}

/** Lowest prices by hour as logarithms by slot. One hour without cheap stock is not a price anybody can plan for. */
export function slotPrices(hourly: ArrayLike<number>): Float64Array {
  return Float64Array.from({ length: Math.floor(hourly.length / SLOT_HOURS) }, (_, slot) =>
    Math.log(median(Array.from({ length: SLOT_HOURS }, (_, hour) => hourly[slot * SLOT_HOURS + hour] || NaN))));
}

/** Average price of the group by slot of the week, against the week around it, as fractions. */
export function weeklyRhythm(series: readonly PriceSeries[], firstSlot: number): number[] {
  const values = Array.from({ length: WEEK }, (): number[] => []);
  for (const { prices } of series) {
    const byWeekSlot = Array.from({ length: WEEK }, (): number[] => []);
    deviations(prices).forEach((value, slot) => { if (!Number.isNaN(value)) byWeekSlot[(firstSlot + slot) % WEEK]!.push(value); });
    byWeekSlot.forEach((known, slot) => { if (known.length) values[slot]!.push(median(known)); });
  }
  const typical = values.map((known) => (known.length ? mean(known) : NaN));
  const middle = mean(typical.filter((value) => !Number.isNaN(value)));
  return typical.map((value) => Math.expm1(value - middle));
}
