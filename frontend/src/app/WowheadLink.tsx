"use client";

import Link from "next/link";
import { wowheadTooltip, type WowheadType } from "@/lib/game";

interface WowheadLinkProps {
  /** Internal app route, e.g. /items/123 */
  href: string;
  /** What the tooltip is about. Without it there is no tooltip. */
  about: readonly [WowheadType, number] | null;
  /** Link display text */
  children: React.ReactNode;
  className?: string;
}

/**
 * Renders a Next.js Link for internal navigation that also triggers
 * Wowhead tooltips on hover via the data-wowhead attribute.
 * The Wowhead script detects data-wowhead lazily on first hover,
 * so no per-component refreshLinks call is needed.
 */
export default function WowheadLink({ href, about, children, className }: WowheadLinkProps) {
  return (
    <Link href={href} data-wowhead={about ? wowheadTooltip(...about) : undefined} data-tooltip-mode="cursor" className={className}>
      {children}
    </Link>
  );
}
