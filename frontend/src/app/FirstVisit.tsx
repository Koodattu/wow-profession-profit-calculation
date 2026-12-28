"use client";

import { useState, type ReactNode } from "react";
import { Notice } from "@/components/Panel";
import { BASE_PATH, FOREVER, HOUSES } from "@/lib/game";
import { matchesRealm } from "@/lib/realm-label";
import { selectedRealm, useSelectedRealm } from "@/lib/selected-realm";
import { saveGame, start, useFirstVisit, type Game } from "@/lib/start";

function choose(game: Game, marketId: number) {
  const elsewhere = start(game, marketId);
  if (elsewhere) window.location.assign(elsewhere);
}

/** Asks for the game and server once, in place of the front page. */
export default function FirstVisit({ children }: { children: ReactNode }) {
  const first = useFirstVisit();
  if (!first) return <div className="front-page">{children}</div>;
  return <div className="mx-auto grid max-w-300 gap-4 py-2 lg:py-6">
    <div className="flex items-center justify-between gap-4">
      <h1 className="page-title">Where do you play?</h1>
      <button type="button" className="button" onClick={() => saveGame(FOREVER ? "forever" : "retail")}>Skip</button>
    </div>
    <div className="grid items-stretch gap-4 lg:grid-cols-2">
      <GamePanel game="retail" title="Retail">{FOREVER
        // eslint-disable-next-line @next/next/no-html-link-for-pages -- the retail site is another build
        ? <a href="/" className="button button-primary min-h-11 w-full">Choose a realm</a>
        : <Realms />}</GamePanel>
      <GamePanel game="forever" title="WoW Forever">
        <ul className="grid flex-1 grid-cols-2 gap-2">
          {HOUSES.map(({ id, name }) => <li key={id}><button type="button" className="button size-full min-h-14 text-sm" onClick={() => choose("forever", id)}>{name}</button></li>)}
        </ul>
      </GamePanel>
    </div>
  </div>;
}

function GamePanel({ game, title, children }: { game: Game; title: string; children: ReactNode }) {
  return <section className="panel flex flex-col gap-4 p-4 lg:p-6" aria-label={title}>
    {/* eslint-disable-next-line @next/next/no-img-element -- already sized for this spot */}
    <img src={`${BASE_PATH}/logos/${game}.webp`} alt={title} width={640} height={game === "forever" ? 522 : 497} className="mx-auto h-28 w-auto lg:h-56" />
    {children}
  </section>;
}

function Realms() {
  const { status, options } = useSelectedRealm();
  const [query, setQuery] = useState("");
  if (status === "error") return <Notice alert retry={() => void selectedRealm.retry()}>Realms did not load.</Notice>;
  const matches = options.filter((option) => matchesRealm(option.fullLabel, query));
  return <div className="grid gap-2">
    <input type="search" aria-label="Search realms" placeholder="Realm name, e.g. Tarren Mill" value={query} autoComplete="off" spellCheck={false}
      onChange={(event) => setQuery(event.target.value)} className="control min-h-11 w-full" />
    <ul aria-label="Matching realms" className="scroll-area h-56 rounded border border-border">
      {matches.map((option) => <li key={option.id} className="border-t border-border/50 first:border-0">
        <button type="button" onClick={() => choose("retail", option.id)} className="min-h-10 w-full px-3 py-2 text-left text-[13px] hover:bg-card-hover pointer-coarse:min-h-11">{option.fullLabel}</button>
      </li>)}
      {status !== "loading" && matches.length === 0 && <li><Notice>No realms match “{query}”.</Notice></li>}
    </ul>
  </div>;
}
