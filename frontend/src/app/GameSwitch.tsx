"use client";

import { BASE_PATH, FOREVER } from "@/lib/game";
import { saveGame, type Game } from "@/lib/start";

const GAMES: Array<{ id: Game; href: string; label: string; current: boolean }> = [
  { id: "retail", href: "/", label: "Retail", current: !FOREVER },
  { id: "forever", href: "/forever", label: "Forever", current: FOREVER },
];

/** Each game is a site of its own, so these load a whole page. */
export default function GameSwitch() {
  return <nav aria-label="Game" className="segmented game-switch shrink-0 flex-nowrap">
    {GAMES.map(({ id, href, label, current }) => <a key={id} href={href} aria-current={current ? "true" : undefined} onClick={() => saveGame(id)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small vector marks gain nothing from the image optimizer */}
      <img src={`${BASE_PATH}/logos/${id}.svg`} alt="" width={22} height={22} />{label}
    </a>)}
  </nav>;
}
