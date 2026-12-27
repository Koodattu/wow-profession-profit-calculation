"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import ItemIcon from "@/components/ItemIcon";
import { FOREVER } from "@/lib/game";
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
  const { rows } = useWatchlistPrices();
  const reached = rows.filter((row) => row.reached).length;
  return <nav aria-label="Primary navigation" className="tabs order-3 w-full min-[1600px]:order-none min-[1600px]:w-auto min-[1600px]:flex-none min-[1600px]:self-end min-[1600px]:overflow-visible">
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
