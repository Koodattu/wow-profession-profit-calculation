"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import HistoryRecords from "@/app/HistoryRecords";
import { wowheadTooltip, wowheadUrl, type WowheadType } from "@/lib/game";
import { getItemQualityClass } from "@/lib/item-quality";
import { useMedia } from "@/lib/use-media";
import ItemIcon from "./ItemIcon";

/**
 * The frame every item and recipe page shares: one bar with the name, the key figures and the buttons, then
 * `detail-side` on the left, `detail-chart` on the right and the recorded prices under the side.
 */
export function DetailPage({ name, icon, quality, fallback, back, meta, facts, wowhead, actions, children }: {
  name: string;
  icon?: string | null;
  quality?: number | null;
  fallback?: string;
  back: { href: string; label: string };
  meta?: string[];
  /** `Fact` elements. */
  facts?: ReactNode;
  wowhead: readonly [WowheadType, number];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return <div className="tall-page flex flex-col gap-3">
    <header className="panel grid items-center gap-x-5 gap-y-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto] min-[106rem]:grid-cols-[minmax(15rem,1fr)_minmax(0,auto)_auto]">
      <div className="flex min-w-0 items-center gap-3">
        <ItemIcon icon={icon} quality={quality} size={40} fallback={fallback} />
        <div className="min-w-0">
          <h1 className={`page-title ${getItemQualityClass(quality)}`}>{name}</h1>
          <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
            <Link href={back.href} className="inline-flex min-h-6 items-center text-accent hover:underline pointer-coarse:min-h-11">← {back.label}</Link>
            {meta?.map((part) => <span key={part}>{part}</span>)}
          </p>
        </div>
      </div>
      {/* A row of its own until the bar is wide enough for one line. */}
      {facts && <dl className="order-last col-span-full flex flex-wrap items-stretch gap-y-2 min-[106rem]:order-none min-[106rem]:col-auto" aria-label="Price facts">{facts}</dl>}
      <div className="flex flex-wrap items-center gap-2 min-[106rem]:col-start-3">
        {actions}
        <a className="button" href={wowheadUrl(...wowhead)} data-wowhead={wowheadTooltip(...wowhead)} target="_blank" rel="noopener noreferrer">Wowhead</a>
      </div>
    </header>
    <div className="detail">{children}</div>
  </div>;
}

export function Fact({ label, children, wide = false }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  return <div className={`flex flex-col justify-between gap-0.5 border-l border-border px-3 first:border-l-0 first:pl-0 ${wide ? "pr-5" : ""}`}><dt className="text-xs text-muted">{label}</dt><dd className="whitespace-nowrap">{children}</dd></div>;
}

/** The recorded prices behind the chart. Open from the start where the side has room for them. */
export function DetailRecords({ id, ...records }: Omit<Parameters<typeof HistoryRecords>[0], "initialOpen"> & { id: string }) {
  const wide = useMedia("(min-width: 80rem)");
  return <section className="panel detail-records" aria-label="Observations"><HistoryRecords key={`${id}:${wide}`} initialOpen={wide} {...records} /></section>;
}
