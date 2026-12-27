"use client";

import type { ReactNode } from "react";
import Hint from "./Hint";

export interface SortState { key: string; direction: "asc" | "desc" }

/** Column heading that sorts. The first click uses the direction that is most useful for that column. */
export default function SortHeader({ label, name, sort, onSort, first = "desc", numeric = true, tip, className = "" }: {
  label: ReactNode;
  name: string;
  sort: SortState;
  onSort(next: SortState): void;
  first?: SortState["direction"];
  numeric?: boolean;
  tip?: ReactNode;
  className?: string;
}) {
  const active = sort.key === name;
  const next = active ? sort.direction === "desc" ? "asc" : "desc" : first;
  return <th scope="col" className={`${numeric ? "num" : ""} ${className}`} aria-sort={active ? sort.direction === "asc" ? "ascending" : "descending" : undefined}>
    <button type="button" className="sort-button" onClick={() => onSort({ key: name, direction: next })}>
      {tip ? <Hint tip={tip} title={typeof label === "string" ? label : undefined}>{label}</Hint> : label}
      <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" className={active ? "" : "opacity-0"}><path d={active && sort.direction === "asc" ? "M4 1 7.5 7h-7z" : "M4 7 .5 1h7z"} fill="currentColor" /></svg>
    </button>
  </th>;
}

/** Sorts a copy of the rows, always keeping missing values last. */
export function sortRows<T>(rows: readonly T[], sort: SortState, value: (row: T, key: string) => number | string | null | undefined): T[] {
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = value(a, sort.key);
    const right = value(b, sort.key);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    return sign * (typeof left === "string" || typeof right === "string" ? String(left).localeCompare(String(right)) : left - right);
  });
}
