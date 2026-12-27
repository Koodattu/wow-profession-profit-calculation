"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import Change, { changeText } from "@/components/Change";
import Hint from "@/components/Hint";
import ItemIcon from "@/components/ItemIcon";
import Panel, { Notice } from "@/components/Panel";
import Segmented from "@/components/Segmented";
import { fetchMarketTiming, type WeekdayEffect } from "@/lib/api";
import { SECTOR_ICONS } from "@/lib/game-icons";
import { serverTime, WEEKDAY_NAMES, WEEKDAYS } from "@/lib/server-time";
import { useApi } from "@/lib/use-api";
import { useNow } from "@/lib/use-now";

type Measure = "traded" | "price";
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** Copper above average, blue below, strength by size. `full` is the value drawn at full strength. */
function tint(value: number, full: number): string {
  const strength = Math.round(Math.min(1, Math.abs(value) / full) * 62);
  return `color-mix(in srgb, ${value > 0 ? "var(--accent)" : "var(--chart-secondary)"} ${strength}%, var(--card))`;
}

export default function TimingClient() {
  const params = useSearchParams();
  const sector = params.get("sector") ?? "all";
  const [measure, setMeasure] = useState<Measure>("traded");
  const timing = useApi(sector, () => fetchMarketTiming(sector));
  const { data } = timing;
  const rows = data?.weekdays ?? [];
  const current = rows.find((row) => row.id === sector);
  const select = (id: string) => window.history.replaceState(null, "", id === "all" ? "/timing" : `/timing?sector=${id}`);

  if (timing.failed) return <div className="panel"><Notice alert retry={timing.retry}>Timing did not load.</Notice></div>;
  return <div className="grid gap-3">
    <h1 className="sr-only">Timing</h1>
    <Panel title={<Hint title="Busy hours" tip={`Units leaving the auction house each hour against an average hour, over the last ${data?.days ?? 120} days. Hours are EU server time.`}>{current && sector !== "all" ? `Busy hours: ${current.name}` : "Busy hours"}</Hint>}
      actions={<span className="flex items-center gap-3 text-xs text-muted"><Legend />Weekly reset Wednesday 05:00</span>}>
      {data?.hours ? <Hours values={data.hours} faded={timing.loading} /> : <div className="min-h-72">{data && <Notice>There is not enough history for this market yet.</Notice>}</div>}
    </Panel>
    <Panel title="Days of the week" actions={<Segmented<Measure> label="Measure" options={[["traded", "Gold traded"], ["price", "Price"]]} value={measure} onChange={setMeasure} />}>
      <div className="scroll-area" role="region" aria-label="Markets by weekday" tabIndex={0}>
        <table className="grid-table min-w-[760px] table-fixed">
          <thead><tr><th scope="col" className="w-52">Market</th>{WEEKDAY_NAMES.map((day) => <th key={day} scope="col" className="text-center">{day}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id} className={row.id === sector ? "bg-card-hover" : ""}>
            <th scope="row"><button type="button" aria-pressed={row.id === sector} onClick={() => select(row.id)}
              className={`row-link flex h-full w-full items-center gap-2 text-left ${row.id === sector ? "font-semibold" : ""}`}><ItemIcon icon={SECTOR_ICONS[row.id]} />{row.name}</button></th>
            {row[measure].map((effect, day) => <Day key={day} effect={effect} full={measure === "traded" ? 0.35 : 0.05} />)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className="border-t border-border px-3 py-2 text-xs text-muted">Against an average day. Faded values changed direction between the first and second half of the period, so do not count on them.</p>
    </Panel>
  </div>;
}

function Day({ effect, full }: { effect: WeekdayEffect | null; full: number }) {
  return <td className="text-center" style={effect?.consistent ? { background: tint(effect.value, full) } : undefined}>
    {effect ? effect.consistent ? changeText(effect.value) : <span className="text-muted opacity-60">{changeText(effect.value)}<span className="sr-only"> (unreliable)</span></span> : <Change value={null} />}
  </td>;
}

function Legend() {
  return <span className="hidden items-center gap-1.5 sm:flex">Quiet
    <span className="h-2.5 w-28 rounded-sm" style={{ background: `linear-gradient(90deg, ${tint(-0.6, 0.6)}, var(--card), ${tint(0.6, 0.6)})` }} />Busy</span>;
}

function Hours({ values, faded }: { values: (number | null)[]; faded: boolean }) {
  const now = useNow();
  const current = now === null ? null : serverTime(new Date(now));
  return <div className={`scroll-area px-3 py-2 ${faded ? "opacity-60" : ""}`} role="region" aria-label="Activity by day and hour" tabIndex={0}>
    <table className="w-full min-w-[900px] table-fixed border-separate border-spacing-0.5 text-center text-xs">
      <thead><tr><th className="w-12" scope="col"><span className="sr-only">Day</span></th>{HOURS.map((hour) => <th key={hour} scope="col" className="pb-1 font-normal text-muted">{String(hour).padStart(2, "0")}</th>)}</tr></thead>
      <tbody>{WEEKDAYS.map((day, weekday) => <tr key={day}>
        <th scope="row" className="pr-2 text-left font-normal text-muted">{day}</th>
        {HOURS.map((hour) => {
          const value = values[weekday * 24 + hour];
          const isNow = current?.weekday === weekday && current.hour === hour;
          const isReset = weekday === 2 && hour === 5;
          return <td key={hour} style={{ background: value === null ? "var(--card)" : tint(value, 0.6) }}
            className={`h-6.5 rounded-sm ${isNow ? "outline-2 outline-foreground" : isReset ? "outline-1 outline-dashed outline-(--gold)" : ""}`}>
            {value === null ? "" : value <= -0.9 ? <span className="text-muted">–</span> : changeText(value, true)}{(isReset || isNow) && <span className="sr-only">{isReset ? " weekly reset" : ""}{isNow ? " now" : ""}</span>}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}
