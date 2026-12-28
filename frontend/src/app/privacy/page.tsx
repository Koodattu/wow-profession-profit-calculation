import type { Metadata } from "next";

export const metadata: Metadata = { title: "About and privacy" };

export default function PrivacyPage() {
  return <article className="panel mx-auto grid max-w-300 gap-x-8 gap-y-5 p-6 leading-6 lg:grid-cols-3 [&_h2]:font-title [&_h2]:text-lg [&_p]:mt-1 [&_p]:text-muted">
    <h1 className="page-title lg:col-span-3">About and privacy</h1>
    <section>
      <h2>Where prices come from</h2>
      <p>Copper reads the EU auction houses of retail World of Warcraft and WoW Forever through Blizzard’s official game data service once an hour. Prices can be up to an hour or so old, and a listing may already be gone.</p>
      <p>Copper is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft, its logos and its icons belong to Blizzard Entertainment. Item tooltips and icons are served by Wowhead.</p>
    </section>
    <section>
      <h2>What stays in your browser</h2>
      <p>There are no accounts. Your game, realm or auction house, watchlist, craft plan and the realms, skills and materials you enter are stored only in this browser, and clearing its data removes them. Copper does not collect character or player data.</p>
    </section>
    <section>
      <h2>Request logs</h2>
      <p>The server may keep standard technical logs of requests for reliability, security and abuse prevention.</p>
    </section>
  </article>;
}
