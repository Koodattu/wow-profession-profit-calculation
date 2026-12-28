/** Fewer days than this make a stray mark, not a shape. */
const MIN_DAYS = 5;
const knownDays = (values: ReadonlyArray<number | null>) => values.filter((value): value is number => value !== null && value > 0);
export const hasShape = (values: ReadonlyArray<number | null> | undefined) => values !== undefined && knownDays(values).length >= MIN_DAYS;

/** Where all but the most unusual tenth of the values lie. */
export function usualRange(values: ReadonlyArray<number | null>): { low: number; high: number } {
  const sorted = knownDays(values).sort((a, b) => a - b);
  return { low: sorted[Math.floor((sorted.length - 1) * 0.05)], high: sorted[Math.ceil((sorted.length - 1) * 0.95)] };
}

/** At most `count` values, each the median of its stretch of time, so hourly noise does not hide the shape. */
export function condense(values: ReadonlyArray<number | null>, count: number): Array<number | null> {
  if (values.length <= count) return [...values];
  return Array.from({ length: count }, (_, index) => {
    const known = knownDays(values.slice(Math.floor(index * values.length / count), Math.floor((index + 1) * values.length / count))).sort((a, b) => a - b);
    return known.length ? known[Math.floor(known.length / 2)] : null;
  });
}

/** Shape of the last weeks, without axes. Values beyond the usual range are held at the edge so one spike cannot flatten the rest. */
export default function Sparkline({ values, width = 72, height = 20, stretch = false }: {
  values: ReadonlyArray<number | null>; width?: number; height?: number;
  /** Fills the width it is given, in one colour: for a cost, up is not good and down is not bad. */
  stretch?: boolean;
}) {
  const known = knownDays(values);
  if (known.length < MIN_DAYS) return <svg width={width} height={height} aria-hidden="true" />;
  const { low, high } = usualRange(values);
  const span = high - low || high || 1;
  const y = (value: number) => height - 2 - Math.min(1, Math.max(0, (value - low) / span)) * (height - 4);
  const step = (width - 4) / Math.max(1, values.length - 1);
  let path = "";
  let drawing = false;
  values.forEach((value, index) => {
    if (value === null || value <= 0) { drawing = false; return; }
    path += `${drawing ? "L" : "M"}${(2 + index * step).toFixed(1)} ${y(value).toFixed(1)}`;
    drawing = true;
  });
  const last = known.at(-1)!;
  const tone = last > known[0] * 1.02 ? "var(--positive)" : last < known[0] * 0.98 ? "var(--negative)" : "var(--muted)";
  return <svg width={stretch ? "100%" : width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={stretch ? "none" : undefined} aria-hidden="true" className="flex-none">
    <path d={path} fill="none" stroke={stretch ? "var(--chart-secondary)" : tone} strokeWidth="1.5" strokeLinejoin="round" vectorEffect={stretch ? "non-scaling-stroke" : undefined} />
  </svg>;
}
