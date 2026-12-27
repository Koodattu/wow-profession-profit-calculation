"use client";

import { useId, useState } from "react";
import { formatHistoryTime, type HistoryRange } from "@/lib/time-ranges";

type Cell = number | string | boolean | null | undefined;
interface RecordRow { time: string; [key: string]: Cell }
export interface HistoryColumn {
  key: string;
  label: string;
  csvLabel: string;
  format?: (value: NonNullable<Cell>) => string;
}

function csvCell(value: Cell): string {
  let text = value == null ? "" : String(value);
  // Item and realm names are external text, never spreadsheet formulas.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export default function HistoryRecords({ rows, columns, range, filename, context, label = "Price observations" }: {
  rows: RecordRow[];
  columns: HistoryColumn[];
  range: HistoryRange;
  filename: string;
  context: Record<string, string | number>;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const id = useId();
  if (rows.length === 0) return null;
  const ordered = [...rows].sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  const pages = Math.ceil(ordered.length / 25);
  const currentPage = Math.min(page, pages - 1);
  const contextKeys = Object.keys(context);
  const csv = open ? [
    [...contextKeys, "time_utc", ...columns.map((column) => column.csvLabel)],
    ...ordered.map((row) => [...contextKeys.map((key) => context[key]), row.time, ...columns.map((column) => row[column.key])]),
  ].map((row) => row.map(csvCell).join(",")).join("\r\n") : "";

  return <div className={open ? "w-full" : ""}>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
      className="min-h-7 text-accent hover:underline pointer-coarse:min-h-11">{open ? "Hide" : "View"} observations ({rows.length.toLocaleString()})</button>
    {open && <div id={id}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <p>The CSV uses copper coins. Blank cells mean no data.</p>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`} download={`${filename}.csv`}
          className="button">Download CSV</a>
      </div>
      <div className="max-w-full overflow-x-auto" role="region" aria-label={`${label}, scroll to compare columns`} tabIndex={0}>
        <table className="grid-table text-right" aria-label={label}>
          <thead><tr><th scope="col">Time</th>
            {columns.map((column) => <th key={column.key} scope="col" className="num">{column.label}</th>)}
          </tr></thead>
          <tbody>{ordered.slice(currentPage * 25, (currentPage + 1) * 25).map((row) => <tr key={row.time}>
            <th scope="row">{formatHistoryTime(row.time, row.resolution === "current" ? "24h" : range)}</th>
            {columns.map((column) => { const value = row[column.key]; return <td key={column.key} className="num">
              {value == null ? <span className="text-muted">Unavailable</span> : column.format ? column.format(value) : typeof value === "number" ? value.toLocaleString() : String(value)}
            </td>; })}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <button type="button" aria-label="Previous observations" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}
          className="button">Previous</button>
        <span>Page {currentPage + 1} of {pages} · newest first</span>
        <button type="button" aria-label="Next observations" disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}
          className="button">Next</button>
      </div>
    </div>}
  </div>;
}
