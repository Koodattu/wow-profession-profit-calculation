export interface PriceScale {
  bottom: number;
  top: number;
  /** One per spike, or per group of close ones: its highest value and when it happened. */
  peaks: Array<{ timestamp: number; value: number }>;
}

/** A spike has to leave the usual range clearly, or hiding its height would mislead. */
const SPIKE_RATIO = 1.4;
/** More than this share of the points is a price level, not a spike. */
const MAX_SPIKE_SHARE = 0.08;
const LABEL_SPACING = 0.07;

/** Supply keeps to this share of a chart's height, below the prices, with some air between the two. */
const SUPPLY_SHARE = 0.24;
const SUPPLY_ROOM = 0.3;
const ROUND_TOPS = [1, 2, 3, 4, 5, 6, 8, 10];

/** Vertical scale that keeps supply bars at the foot of a price chart: zero is the floor, and only the marks up to `top` are named. */
export function supplyScale(values: readonly number[]): { ticks: number[]; domain: [number, number] } {
  const largest = Math.max(1, ...values);
  const power = 10 ** Math.floor(Math.log10(largest));
  const top = ROUND_TOPS.find((factor) => factor * power >= largest)! * power;
  return { ticks: top % 2 === 0 ? [0, top / 2, top] : [0, top], domain: [0, top / SUPPLY_SHARE] };
}

/** Lower end of a price axis that leaves room for supply under its lowest price. */
export const aboveSupply = (bottom: number, top: number) => bottom - (top - bottom) * SUPPLY_ROOM / (1 - SUPPLY_ROOM);

/** Round values (1, 2 or 5 times a power of ten) inside a range, about five of them. */
export function niceTicks(bottom: number, top: number): number[] {
  const rough = (top - bottom) / 5;
  if (!(rough > 0)) return [bottom];
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].find((factor) => factor * power >= rough)! * power);
  const ticks: number[] = [];
  for (let tick = Math.ceil(bottom / step) * step; tick <= top; tick += step) ticks.push(Math.round(tick));
  return ticks;
}

/**
 * Vertical range that shows everyday price moves even when a few hours went far above them.
 * Points are in time order.
 */
export function priceScale(points: ReadonlyArray<{ timestamp: number; [key: string]: unknown }>, keys: readonly string[]): PriceScale | null {
  const highs = points.map((point) => Math.max(...keys.map((key) => (typeof point[key] === "number" ? point[key] : -Infinity))));
  const values = points.flatMap((point) => keys.flatMap((key) => (typeof point[key] === "number" ? [point[key]] : []))).sort((a, b) => a - b);
  if (values.length < 2) return null;
  const at = (share: number) => values[Math.round((values.length - 1) * share)];
  const usualHigh = at(1 - MAX_SPIKE_SHARE);
  const limit = Math.max(usualHigh + (usualHigh - at(0.1)), usualHigh * 1.05);
  const spiking = values.at(-1)! > limit * SPIKE_RATIO;
  // What it costs right now has to be readable, however unusual it is.
  const latest = keys.map((key) => points.findLast((point) => typeof point[key] === "number")?.[key] as number | undefined ?? 0);
  const usual = spiking ? Math.max(values.findLast((value) => value <= limit)!, ...latest) : values.at(-1)!;
  const high = values.at(-1)! > usual * SPIKE_RATIO ? usual : values.at(-1)!;
  const low = values[0];
  const padding = (high - low) * 0.08 || high * 0.05 || 1;
  const top = Math.ceil(high + padding);
  const peaks: PriceScale["peaks"] = [];
  if (high < values.at(-1)!) {
    let current: PriceScale["peaks"][number] | null = null;
    points.forEach(({ timestamp }, index) => {
      const value = highs[index];
      if (value === -Infinity) return;
      if (value <= top) { current = null; return; }
      if (current === null) { current = { timestamp, value }; peaks.push(current); }
      else if (value > current.value) Object.assign(current, { timestamp, value });
    });
  }
  // Labels need room beside each other; the tallest spikes are the ones people ask about.
  const room = (points.at(-1)!.timestamp - points[0].timestamp) * LABEL_SPACING;
  const labelled = peaks.sort((a, b) => b.value - a.value)
    .filter((peak, index, all) => all.findIndex((taller) => Math.abs(taller.timestamp - peak.timestamp) < room || taller === peak) === index);
  return {
    bottom: Math.max(0, Math.floor(low - padding)), top,
    peaks: labelled.sort((a, b) => a.timestamp - b.timestamp),
  };
}
