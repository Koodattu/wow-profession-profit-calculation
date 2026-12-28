"use client";

import type { ReactNode } from "react";
import { useMedia } from "@/lib/use-media";

/** Sets a long table with few columns in two halves side by side when the window has room for both. */
export default function Halves<T>({ rows, narrow, children }: { rows: T[]; narrow: boolean; children(rows: T[]): ReactNode }) {
  const wide = useMedia("(min-width: 100rem)");
  if (!narrow || !wide || rows.length < 20) return children(rows);
  const middle = Math.ceil(rows.length / 2);
  return <div className="grid grid-cols-2 items-start gap-x-3">{children(rows.slice(0, middle))}{children(rows.slice(middle))}</div>;
}
