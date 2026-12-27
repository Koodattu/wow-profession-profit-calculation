import type { Metadata } from "next";
import { Geist, Marcellus } from "next/font/google";
import Link from "next/link";
import { FOREVER } from "@/lib/game";
import GlobalSearch from "./GlobalSearch";
import MarketScope from "./MarketScope";
import MarketStatus from "./MarketStatus";
import NavSettings from "./NavSettings";
import PrimaryNav from "./PrimaryNav";
import WowheadTooltips from "./WowheadTooltips";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Titles only. Close in spirit to the lettering of the game's own windows.
const marcellus = Marcellus({
  variable: "--font-marcellus",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: FOREVER ? { default: "Copper: WoW Forever auction house prices and crafting (EU)", template: "%s · Copper Forever" }
    : { default: "Copper: WoW auction house prices and flips (EU)", template: "%s · Copper" },
  description: `EU auction house price movers, flips, crafting profits and a watchlist for World of Warcraft${FOREVER ? " Forever" : ""}.`,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${marcellus.variable} antialiased`}>
      <body className="flex flex-col font-sans">
        <a href="#main-content" className="sr-only rounded bg-accent px-4 py-3 font-medium text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50">Skip to content</a>
        <header className="top-0 z-40 border-b border-border bg-raised lg:sticky">
          <div className="mx-auto flex min-h-13 max-w-480 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 pt-2 lg:gap-x-4 lg:px-4 min-[1600px]:flex-nowrap min-[1600px]:pt-0">
            <Link href="/" className="flex shrink-0 items-center gap-2 text-foreground" aria-label="Copper, front page">
              <Coin />
              <span className="font-title hidden text-xl leading-none sm:block">Copper</span>
            </Link>
            <GameSwitch />
            <PrimaryNav />
            <GlobalSearch />
            <div className="flex shrink-0 items-center gap-4 max-sm:contents">
              <MarketScope><MarketStatus /></MarketScope>
              <NavSettings />
              <Link href="/privacy" aria-label="About and privacy" className="-mx-2 grid size-8 max-sm:order-2 place-items-center rounded text-muted hover:text-foreground pointer-coarse:size-11">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.6" /><path d="M8 7.4v3.8M8 4.8v.1" /></svg>
              </Link>
            </div>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-480 flex-1 scroll-mt-28 px-3 py-3 outline-none lg:px-4"><MarketScope>{children}</MarketScope></main>
        <WowheadTooltips />
      </body>
    </html>
  );
}

/** Each game is a site of its own, so these load a whole page. */
function GameSwitch() {
  return <nav aria-label="Game" className="segmented shrink-0 flex-nowrap">
    {[["/", "Retail", !FOREVER], ["/forever", "Forever", FOREVER]].map(([href, label, current]) =>
      <a key={String(href)} href={String(href)} aria-current={current ? "true" : undefined}>{label}</a>)}
  </nav>;
}

function Coin() {
  return <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="15" fill="#7a3f1d" />
    <circle cx="16" cy="15" r="14" fill="#d98a58" />
    <circle cx="16" cy="15" r="10.5" fill="none" stroke="#8c4a24" strokeWidth="1.5" />
    <path d="M20.2 11.2a5.6 5.6 0 1 0 0 7.6" fill="none" stroke="#5d2d12" strokeWidth="2.6" strokeLinecap="round" />
  </svg>;
}
