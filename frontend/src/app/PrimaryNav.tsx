"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import ItemIcon from "@/components/ItemIcon";
import { FOREVER } from "@/lib/game";
import { useWatchAlerts } from "@/features/watch-alerts";
import { useWatchlistPrices } from "@/features/watchlist-prices";

const sections = [
  { href: "/items", label: "Market", icon: "inv_misc_coin_02", paths: ["/items"] },
  { href: "/flipping", label: "Flips", icon: "achievement_guildperk_cashflow_rank2", paths: ["/flipping"] },
  { href: "/economy", label: "Economy", icon: "inv_misc_coin_17", paths: ["/economy"] },
  ...(FOREVER ? [] : [{ href: "/timing", label: "Timing", icon: "inv_misc_pocketwatch_01", paths: ["/timing"] }]),
  { href: "/professions", label: "Crafting", icon: "trade_blacksmithing", paths: ["/professions", "/recipes"] },
  { href: "/craft-plan", label: "Craft plan", icon: "inv_misc_note_01", paths: ["/craft-plan"] },
  { href: "/watchlist", label: "Watchlist", icon: "inv_misc_spyglass_03", paths: ["/watchlist"] },
];

export default function PrimaryNav() {
  const pathname = usePathname();
  const watched = useWatchlistPrices();
  useWatchAlerts(watched);
  const nav = useRef<HTMLElement>(null);
  // On a phone the tabs scroll sideways, and the current one may lie outside the screen.
  useEffect(() => {
    const tab = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (tab) nav.current!.scrollLeft = tab.offsetLeft - (nav.current!.clientWidth - tab.clientWidth) / 2;
  }, [pathname]);
  const reached = watched.rows.filter((row) => row.reached).length;
  return <nav ref={nav} aria-label="Primary navigation" className="tabs header-tabs order-3 w-full min-[1600px]:order-none min-[1600px]:w-auto min-[1600px]:flex-none">
    {sections.map(({ href, label, icon, paths }) => {
      const active = paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
      return <Link key={href} href={href} aria-current={active ? pathname === href ? "page" : "location" : undefined}
        className="tab">
        <ItemIcon icon={icon} size={20} />{label}
        {href === "/watchlist" && reached > 0 && <span className="rounded-full bg-positive px-1.5 text-[11px] font-semibold leading-4 text-background" aria-label={`${reached} at target price`}>{reached}</span>}
      </Link>;
    })}
  </nav>;
}
