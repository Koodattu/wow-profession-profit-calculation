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

export default function HistoryRecords({ rows, columns, range, filename, context, label = "Price observations", initialOpen = false }: {
  rows: RecordRow[];
  columns: HistoryColumn[];
  range: HistoryRange;
  filename: string;
  context: Record<string, string | number>;
  label?: string;
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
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

  return <>
    <div className="panel-head">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="mr-auto text-[13px] text-accent hover:underline pointer-coarse:min-h-11">{open ? "Hide" : "View"} observations ({rows.length.toLocaleString("en-GB")})</button>
      {open && <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`} download={`${filename}.csv`} className="button">Download CSV</a>}
    </div>
    {open && <div id={id} className="scroll-area" role="region" aria-label={`${label}, scroll to compare columns`} tabIndex={0}>
      <table className="grid-table sticky-head text-right" aria-label={label}>
        <thead><tr><th scope="col">Time</th>
          {columns.map((column) => <th key={column.key} scope="col" className="num">{column.label}</th>)}
        </tr></thead>
        <tbody>{ordered.slice(currentPage * 25, (currentPage + 1) * 25).map((row) => <tr key={row.time}>
          <th scope="row">{formatHistoryTime(row.time, row.resolution === "current" ? "24h" : range)}</th>
          {columns.map((column) => { const value = row[column.key]; return <td key={column.key} className="num">
            {value == null ? <span className="text-muted">Unavailable</span> : column.format ? column.format(value) : typeof value === "number" ? value.toLocaleString("en-GB") : String(value)}
          </td>; })}
        </tr>)}</tbody>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs text-muted">
        {pages > 1 && <><button type="button" aria-label="Previous observations" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}
          className="button">Previous</button>
        <span>Page {currentPage + 1} of {pages}</span>
        <button type="button" aria-label="Next observations" disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}
          className="button">Next</button></>}
        <p className="w-full">The CSV uses copper coins. Blank cells mean no data.</p>
      </div>
    </div>}
  </>;
}
