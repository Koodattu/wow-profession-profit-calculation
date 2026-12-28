/** Fewer days than this make a stray mark, not a shape. */
const MIN_DAYS = 5;
const knownDays = (values: ReadonlyArray<number | null>) => values.filter((value): value is number => value !== null && value > 0);
export const hasShape = (values: ReadonlyArray<number | null> | undefined) => values !== undefined && knownDays(values).length >= MIN_DAYS;

/** Shape of the last weeks, without axes. Values beyond the usual range are held at the edge so one spike cannot flatten the rest. */
export default function Sparkline({ values, width = 72, height = 20 }: { values: ReadonlyArray<number | null>; width?: number; height?: number }) {
  const known = knownDays(values);
  if (known.length < MIN_DAYS) return <svg width={width} height={height} aria-hidden="true" />;
  const sorted = [...known].sort((a, b) => a - b);
  const low = sorted[Math.floor((sorted.length - 1) * 0.05)];
  const high = sorted[Math.ceil((sorted.length - 1) * 0.95)];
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
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="flex-none">
    <path d={path} fill="none" stroke={tone} strokeWidth="1.5" strokeLinejoin="round" />
  </svg>;
}
