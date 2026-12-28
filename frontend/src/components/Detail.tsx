"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { wowheadTooltip, wowheadUrl, type WowheadType } from "@/lib/game";
import { getItemQualityClass } from "@/lib/item-quality";
import ItemIcon from "./ItemIcon";

/**
 * The frame every item and recipe page shares: a card with the name, the figures and the buttons on the left,
 * the charts in the middle and what surrounds the item on the right.
 */
export function DetailPage({ name, icon, quality, fallback, back, meta, card, wowhead, actions, listings, aside, children }: {
  name: string;
  icon?: string | null;
  quality?: number | null;
  fallback?: string;
  back: { href: string; label: string };
  meta?: string[];
  /** What the card says between the name and the buttons. */
  card?: ReactNode;
  wowhead: readonly [WowheadType, number];
  actions?: ReactNode;
  /** Takes the column beside the card, with its filters under the card. */
  listings?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return <div className={`detail ${listings ? "detail-listings" : ""}`}>
    <div>
      <section className="panel detail-card grid gap-3 p-3" aria-labelledby="detail-name">
        <div className="flex min-w-0 items-center gap-3">
          <ItemIcon icon={icon} quality={quality} size={40} fallback={fallback} />
          <div className="min-w-0">
            <h1 id="detail-name" className={`page-title ${getItemQualityClass(quality)}`}>{name}</h1>
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
              <Link href={back.href} className="inline-flex min-h-6 items-center text-accent hover:underline pointer-coarse:min-h-11">← {back.label}</Link>
              {meta?.map((part) => <span key={part}>{part}</span>)}
            </p>
          </div>
        </div>
        {card}
        <div className="flex gap-2 *:flex-1 *:justify-center">
          {actions}
          <a className="button" href={wowheadUrl(...wowhead)} data-wowhead={wowheadTooltip(...wowhead)} target="_blank" rel="noopener noreferrer">Wowhead</a>
        </div>
      </section>
      {listings}
    </div>
    <div className="detail-main">{children}</div>
    {aside && <aside>{aside}</aside>}
  </div>;
}
