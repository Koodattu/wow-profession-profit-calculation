"use client";

import { HISTORY_RANGES, type HistoryRange } from "@/lib/time-ranges";

interface Props {
  value: HistoryRange;
  onChange: (next: HistoryRange) => void;
}

export default function TimeRangeTabs({ value, onChange }: Props) {
  return (
    <div className="segmented" role="group" aria-label="History range">
      {HISTORY_RANGES.map((range) => (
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
