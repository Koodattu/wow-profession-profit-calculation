import type { WeekdayEffect } from "@/lib/api";
import { WEEKDAYS } from "@/lib/server-time";
import { changeText } from "./Change";

/** Seven bars around an average day. Days whose pattern did not repeat are drawn faint. */
export default function WeekdayBars({ effects, height = 132 }: { effects: (WeekdayEffect | null)[]; height?: number }) {
  const limit = Math.max(0.02, ...effects.map((effect) => Math.abs(effect?.value ?? 0)));
  const plot = height - 48;
  const up = Math.max(0, ...effects.map((effect) => effect?.value ?? 0)) / limit;
  const down = Math.max(0, ...effects.map((effect) => -(effect?.value ?? 0))) / limit;
  const zero = 16 + (up / (up + down || 1)) * plot;
  const unit = plot / (up + down || 1) / limit;
  return <div className="grid grid-cols-7 gap-1.5" style={{ height }}>
    {effects.map((effect, day) => {
      const size = Math.max(1, Math.abs(effect?.value ?? 0) * unit);
      const positive = (effect?.value ?? 0) >= 0;
      return <div key={day} className={`relative text-center text-xs ${effect?.consistent ? "" : "text-muted"}`}>
        {effect && <>
          <span className="absolute inset-x-0" style={{ top: positive ? zero - size - 16 : zero + size }}>{changeText(effect.value)}</span>
          <span className={`absolute inset-x-1 rounded-sm ${positive ? "bg-accent" : "bg-(--chart-secondary)"} ${effect.consistent ? "" : "opacity-35"}`} style={{ top: positive ? zero - size : zero, height: size }} />
        </>}
        <span className="absolute inset-x-0 border-t border-border" style={{ top: zero }} />
        <span className="absolute inset-x-0 bottom-0 text-muted">{WEEKDAYS[day]}</span>
      </div>;
    })}
  </div>;
}
