"use client";

import { useMemo, useState, type ReactNode } from "react";
import { RankedText } from "@/components/ItemLink";
import { niceTicks, priceScale, supplyScale } from "@/lib/price-scale";
import { FOREVER } from "@/lib/game";
import { compactGold } from "@/lib/money";
import { resetsBetween } from "@/lib/server-time";
import { formatHistoryTime, isDailyHistoryRange, type HistoryRange } from "@/lib/time-ranges";
import { ComposedChart, Line, Bar, XAxis, YAxis, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts";

interface ChartPoint {
  time: string;
  [key: string]: number | string | null;
}

interface ChartSeries {
  key: string;
  label: string;
  color: string;
  /** Supply is drawn as faint bars behind the lines, on an axis of its own. A tip only shows up in the tooltip. */
  type?: "line" | "bar" | "supply" | "tip";
  formatValue?: (value: number) => string;
  dash?: string;
}

interface Props {
  range: HistoryRange;
  data: ChartPoint[];
  series: ChartSeries[];
  formatValue: (value: number) => string;
  title?: string;
  /** Scales to the usual range and holds brief spikes at the top edge, labelled with their true price. */
  pinSpikes?: boolean;
}

const MAX_DOTTED_POINTS = 60;
/** Light enough to read the price lines in front of the bars. */
const SUPPLY_OPACITY = 0.28;
/** Prices from a gold up are written without copper, so closer ticks would repeat their label. */
const smallestStep = (bottom: number) => bottom >= 10_000 ? 100 : 1;
const count = (value: number) => Math.round(value).toLocaleString("en-GB");
const compactCount = (value: number) => compactGold(value * 10_000);

function parseNumericValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function formatAxisDate(value: unknown, range: HistoryRange, fewDays: boolean): string {
  const date = new Date(typeof value === "number" ? value : String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  const clock = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (range === "24h") return clock;
  const day = date.toLocaleDateString("en-GB", {
    day: "2-digit", month: "2-digit", year: range === "all" || range === "1y" ? "numeric" : undefined,
    timeZone: isDailyHistoryRange(range) ? "UTC" : undefined,
  }).replaceAll("/", ".");
  // The same date under several marks says nothing.
  return fewDays ? `${day} ${clock}` : day;
}

function CustomTooltipContent({
  active,
  payload,
  label,
  formatValue,
  series,
  range,
}: {
  active?: boolean;
  payload?: Array<{ payload?: Record<string, unknown> }>;
  label?: unknown;
  formatValue: (value: number) => string;
  series: ChartSeries[];
  range: HistoryRange;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div className="game-tip static!">
      <p className="mb-1.5 text-(--silver)">{formatHistoryTime(typeof label === "number" ? label : String(label ?? ""), range)}</p>
      {payload[0]?.payload?.missingObservation ? <p>No data</p> :
      series.map((item, index) => {
        const parsed = parseNumericValue(payload[0]?.payload?.[item.key]);
        const valueLabel = parsed === null ? "–" : (item.formatValue ?? (item.type === "supply" ? count : formatValue))(parsed);

        return (
          <div key={item.key} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: index === 0 ? 0 : 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: item.type === "tip" ? "transparent" : item.color, display: "inline-block" }} />
            <span style={{ minWidth: 90 }}>{item.label}</span>
            <span>{valueLabel}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function HistoryLineChart({ data, series, formatValue, title, range, pinSpikes = false }: Props) {
  const supply = series.find((item) => item.type === "supply");
  const [full, setFull] = useState(false);
  const plot = useMemo(() => {
    const observations = data.map((point) => ({ ...point, timestamp: new Date(point.time).getTime() }))
      .filter((point) => Number.isFinite(point.timestamp)).sort((a, b) => a.timestamp - b.timestamp);
    const interval = (isDailyHistoryRange(range) ? 24 : 1) * 3_600_000;
    const points: Array<ChartPoint & { timestamp: number }> = [];
    for (const point of observations) {
      const previous = points.at(-1);
      if (previous && point.timestamp - previous.timestamp > interval * 1.5) {
        // One explicit empty point breaks the line without manufacturing observations.
        points.push({ ...Object.fromEntries(series.map((item) => [item.key, null])),
          time: "", timestamp: previous.timestamp + interval, missingObservation: 1 });
      }
      points.push(point);
    }
    const first = observations[0]?.timestamp ?? 0;
    const last = observations.at(-1)?.timestamp ?? first;
    const marks = Math.min(5, observations.length);
    const ticks = marks < 2 ? [first] : Array.from({ length: marks }, (_, index) => first + (last - first) * index / (marks - 1));
    const known = (items: ChartSeries[]) => items.flatMap(({ key }) => points.flatMap((point) => parseNumericValue(point[key]) ?? []));
    const priced = series.filter(({ type }) => type !== "supply" && type !== "tip");
    const highest = Math.max(1, ...known(priced));
    const scale = pinSpikes ? priceScale(points, priced.map((item) => item.key)) ?? { bottom: 0, top: Math.ceil(highest * 1.08), peaks: [] } : null;
    const supplied = series.filter(({ type }) => type === "supply");
    const stock = supplied.length ? supplyScale(known(supplied)) : null;
    // Hourly ranges are short enough for the weekly rhythm to be worth marking.
    const resets = FOREVER || isDailyHistoryRange(range) || last - first < 3 * 86_400_000 ? [] : resetsBetween(first, last);
    // Half an interval on both sides keeps the first and last bars inside the plot.
    return { points, ticks, scale, highest, stock, resets, fewDays: !isDailyHistoryRange(range) && last - first < 4 * 86_400_000, domain: [first - interval / 2, last + interval / 2] };
  }, [data, pinSpikes, range, series]);
  const { scale, stock } = plot;
  const pinned = scale !== null && scale.peaks.length > 0 && !full;
  const top = scale === null ? null : full ? Math.ceil(plot.highest * 1.02) : scale.top;
  const drawnSeries = series.filter(({ type }) => type !== "tip");
  // The tooltip keeps reading the recorded values; only the drawn line stops at the edge.
  const drawn = (key: string) => (point: ChartPoint) => {
    const value = parseNumericValue(point[key]);
    return pinned && value !== null ? Math.min(value, scale.top) : value;
  };
  const legend: ReactNode = (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {(drawnSeries.length > 1 || drawnSeries[0]?.label !== title) && drawnSeries.map((line) => (
        <div key={line.key} className="flex items-center gap-1.5">
          <svg width="20" height="10" aria-hidden="true"><line x1="0" y1="5" x2="20" y2="5" stroke={line.color} strokeOpacity={line.type === "supply" ? SUPPLY_OPACITY : line.type === "bar" ? 0.55 : 1} strokeWidth={line.type === "bar" || line.type === "supply" ? 6 : 2} strokeDasharray={line.dash} /></svg>
          <span>{line.label}</span>
        </div>
      ))}
      {plot.resets.length > 0 && <div className="flex items-center gap-1.5">
        <svg width="20" height="10" aria-hidden="true"><line x1="10" y1="0" x2="10" y2="10" stroke="var(--gold)" strokeDasharray="2 2" /></svg><span>Weekly reset</span>
      </div>}
      {scale !== null && scale.peaks.length > 0 && <button type="button" aria-pressed={full} onClick={() => setFull(!full)} className="text-accent hover:underline pointer-coarse:min-h-11">
        {full ? "Fit to usual prices" : "Show full spikes"}
      </button>}
    </div>
  );

  return (
    <div className="flex w-full flex-1 flex-col">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        {title ? <h3 className="text-sm text-muted mb-0"><RankedText>{title}</RankedText></h3> : <div />}
        {legend}
      </div>
      <div className={`relative flex-1 ${supply ? "min-h-80 lg:min-h-90" : "min-h-56"}`}>
        <div className="absolute inset-0"><ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={plot.points} aria-label={title ?? "Price history"} margin={{ top: pinned ? 20 : 8, right: supply ? 0 : pinned ? 36 : 16, left: 0, bottom: 4 }}>
            <CartesianGrid yAxisId="left" stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="timestamp" type="number" scale="time" domain={plot.domain} ticks={plot.ticks}
              tick={{ fill: "var(--muted)", fontSize: 12 }} tickFormatter={(value) => formatAxisDate(value, range, plot.fewDays)} minTickGap={24} />
            {plot.resets.map((time) => <ReferenceLine key={time} yAxisId="left" x={time} stroke="var(--gold)" strokeOpacity={0.35} strokeDasharray="2 4" />)}
            <YAxis
              yAxisId="left" domain={scale && top !== null ? [scale.bottom, top] : [0, "auto"]} allowDataOverflow={scale !== null}
              ticks={scale && top !== null ? niceTicks(scale.bottom, top, smallestStep(scale.bottom)) : undefined}
              tick={{ fill: "var(--muted)", fontSize: 12 }}
              tickFormatter={(value) => {
                const parsed = parseNumericValue(value);
                if (parsed === null) return "–";
                return formatValue(parsed);
              }}
              width={76} tickCount={5}
            />
            {stock && <YAxis yAxisId="supply" orientation="right" domain={[0, stock.top]} ticks={stock.ticks} width={48}
              tick={{ fill: "var(--muted)", fontSize: 12 }} tickFormatter={compactCount} />}
            <Tooltip filterNull={false} content={<CustomTooltipContent formatValue={formatValue} series={series} range={range} />} />
            {/* Supply goes first, so the price lines stay on top. */}
            {supply && <Bar yAxisId="supply" dataKey={supply.key} name={supply.label} fill={supply.color} fillOpacity={SUPPLY_OPACITY} maxBarSize={56} isAnimationActive={false} />}
            {drawnSeries.map((item) => {
              if (item === supply) return null;
              if (item.type === "bar") {
                return <Bar key={item.key} yAxisId="left" dataKey={item.key} name={item.label} fill={item.color} fillOpacity={0.55} isAnimationActive={false} />;
              }

              return <Line key={item.key} yAxisId="left" dataKey={pinned ? drawn(item.key) : item.key} id={item.key} name={item.label} stroke={item.color} strokeWidth={1.75}
                strokeDasharray={item.dash} dot={plot.points.length > MAX_DOTTED_POINTS ? false : { r: 1.5, fill: item.color, strokeWidth: 0 }} type="linear" isAnimationActive={false} />;
            })}
            {pinned && scale.peaks.map((peak) => <ReferenceDot key={peak.timestamp} yAxisId="left" x={peak.timestamp} y={scale.top} r={3} fill="var(--foreground)" stroke="none"
              label={{ value: formatValue(peak.value), position: "top", fill: "var(--foreground)", fontSize: 11 }} />)}
          </ComposedChart>
        </ResponsiveContainer></div>
      </div>
    </div>
  );
}
