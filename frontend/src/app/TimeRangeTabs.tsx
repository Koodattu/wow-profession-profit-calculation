"use client";

import { HISTORY_RANGES, type HistoryRange } from "@/lib/time-ranges";

interface Props {
  value: HistoryRange;
  onChange: (next: HistoryRange) => void;
  ranges?: typeof HISTORY_RANGES;
}

export default function TimeRangeTabs({ value, onChange, ranges = HISTORY_RANGES }: Props) {
  return (
    <div className="segmented" role="group" aria-label="History range">
      {ranges.map((range) => (
        <button
          key={range.value}
          type="button"
          aria-pressed={range.value === value}
          onClick={() => onChange(range.value)}
        >
          {range.label}
        </button>
      ))}
    </div>
  );
}
