import Hint from "@/components/Hint";
import { WEEKDAYS } from "@/lib/server-time";
import { percent } from "./FlipsPage";

const SLOT_HOURS = 3;
const SLOTS_A_DAY = 24 / SLOT_HOURS;
const HALF = 14;
/** The weekly reset, Wednesday 05:00, in slots. */
const RESET = 2 * SLOTS_A_DAY + 5 / SLOT_HOURS;
const slotName = (slot: number) => `${WEEKDAYS[Math.floor(slot / SLOTS_A_DAY)]} ${String(slot % SLOTS_A_DAY * SLOT_HOURS).padStart(2, "0")}:00`;

/** When this kind of item is cheap and dear, from Monday to Sunday against its average price. */
export default function WeekPrices({ values }: { values: (number | null)[] }) {
  const known = values.flatMap((value, slot) => value === null ? [] : [{ value, slot }]);
  if (!known.length) return null;
  const cheapest = known.reduce((best, entry) => entry.value < best.value ? entry : best);
  const dearest = known.reduce((best, entry) => entry.value > best.value ? entry : best);
  // Small differences stay small: 3% fills the height unless something goes beyond it.
  const full = Math.max(0.03, dearest.value, -cheapest.value);
  return <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-3 py-2 text-[13px]">
    <span><span className="text-muted"><Hint tip="The usual price of these items through the week in the last five weeks. Server time.">Cheapest</Hint> </span><strong>{slotName(cheapest.slot)}</strong>
      <span className="text-muted">, dearest </span><strong>{slotName(dearest.slot)}</strong>
      <span className="text-muted">, difference </span><strong>{percent((1 + dearest.value) / (1 + cheapest.value) - 1)}</strong></span>
    <div aria-hidden="true" className="relative grid min-w-64 max-w-3xl flex-1 grid-cols-7">
      {WEEKDAYS.map((day, weekday) => <div key={day} className="border-l border-border px-px first:border-l-0">
        <div className="flex gap-px" style={{ height: 2 * HALF }}>
          {values.slice(weekday * SLOTS_A_DAY, (weekday + 1) * SLOTS_A_DAY).map((value, index) => {
            const size = value === null ? 0 : Math.max(1, Math.abs(value) / full * HALF);
            return <span key={index} className={`flex-1 ${(value ?? 0) >= 0 ? "bg-accent" : "bg-(--chart-secondary)"}`}
              style={{ height: size, marginTop: (value ?? 0) >= 0 ? HALF - size : HALF }} />;
          })}
        </div>
        <div className="text-center text-xs text-muted">{day}</div>
      </div>)}
      <span className="absolute top-0 border-l border-dashed border-(--gold)" style={{ left: `${RESET / values.length * 100}%`, height: 2 * HALF }} />
    </div>
    <span className="flex items-center gap-1.5 text-xs text-muted"><span aria-hidden="true" className="h-3 border-l border-dashed border-(--gold)" />Weekly reset</span>
  </div>;
}
