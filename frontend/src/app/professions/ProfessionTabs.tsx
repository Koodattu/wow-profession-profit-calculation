import Link from "next/link";
import ItemIcon from "@/components/ItemIcon";
import type { Profession } from "@/lib/api";
import { professionIcon, professionShortName } from "@/lib/game-icons";

/** Profession switcher in the manner of the game's profession book. `current` is null on the overview. */
export default function ProfessionTabs({ professions, current }: { professions: Profession[]; current: number | null }) {
  return <nav aria-label="Professions" className="tabs z-1 shrink-0 px-2 [--tab-page:var(--raised)]">
    <Link href="/professions" aria-current={current === null ? "page" : undefined} className="tab"><ItemIcon icon="inv_misc_book_09" size={20} />Best crafts</Link>
    {[...professions].sort((a, b) => a.name.localeCompare(b.name)).map((profession) => <Link key={profession.id} href={`/professions/${profession.id}`} aria-current={profession.id === current ? "page" : undefined} className="tab"><ItemIcon icon={professionIcon(profession.name)} size={20} />{professionShortName(profession.name)}</Link>)}
  </nav>;
}
