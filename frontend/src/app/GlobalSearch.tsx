"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ItemIcon from "@/components/ItemIcon";
import { Rank } from "@/components/ItemLink";
import ItemName from "@/components/ItemName";
import Money from "@/components/Money";
import { fetchSearch, type SearchResult } from "@/lib/api";
import { professionIcon, professionShortName } from "@/lib/game-icons";
import { getItemQualityClass } from "@/lib/item-quality";

interface Answer { query: string; result: SearchResult | null }

/** Search from anywhere. "/" focuses it, arrows and Enter open a result. */
export default function GlobalSearch() {
  const router = useRouter();
  const listId = useId();
  const [value, setValue] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const query = value.trim();
  const current = answer?.query === query ? answer : null;

  useEffect(() => {
    if (!query) return;
    let live = true;
    const timer = setTimeout(() => {
      fetchSearch(query).then((result) => { if (live) setAnswer({ query, result }); }).catch(() => { if (live) setAnswer({ query, result: null }); });
    }, 150);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || target.closest("input, textarea, select, [contenteditable]")) return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const options = [
    ...(current?.result?.items ?? []).slice(0, 10).map((item) => ({ href: `/items/${item.id}`, item, recipe: null })),
    ...(current?.result?.pets ?? []).slice(0, 4).map((pet) => ({ href: `/items/${pet.itemId}?pet=${encodeURIComponent(pet.name)}`, item: { ...pet, itemQuality: pet.quality, qualityRank: null }, recipe: null })),
    ...(current?.result?.recipes ?? []).slice(0, 6).map((recipe) => ({ href: `/recipes/${recipe.id}`, item: null, recipe })),
  ];

  function go(href: string) {
    setOpen(false);
    setValue("");
    setActive(-1);
    input.current?.blur();
    router.push(href);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") { setOpen(false); input.current?.blur(); return; }
    if (event.key === "Enter") {
      event.preventDefault();
      if (options[active]) go(options[active].href);
      else if (query) go(`/items?search=${encodeURIComponent(query)}`);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (options.length) setActive((index) => (index + (event.key === "ArrowDown" ? 1 : index < 0 ? options.length : options.length - 1)) % options.length);
  }

  const show = open && query !== "";
  return <div className="relative min-w-0 flex-1 max-sm:order-1 max-sm:basis-[min(70%,calc(100%-8rem))] lg:ml-auto lg:max-w-96">
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"><path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10Zm3.6-1.4L14.5 14.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
    <input ref={input} type="search" role="combobox" aria-label="Search items and recipes" aria-expanded={show} aria-controls={listId} aria-autocomplete="list"
      aria-activedescendant={show && active >= 0 ? `${listId}-${active}` : undefined} autoComplete="off" spellCheck={false} maxLength={100}
      placeholder="Search items and recipes" value={value} className="control w-full pl-8 pr-8"
      onChange={(event) => { setValue(event.target.value); setOpen(true); setActive(-1); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} />
    {!value && <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1.5 text-[11px] text-muted lg:block">/</kbd>}
    <ul id={listId} role="listbox" aria-label="Search results" hidden={!show}
      className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[70vh] min-w-72 overflow-y-auto rounded-md border border-border bg-raised py-1 shadow-xl">
      {options.map(({ href, item, recipe }, index) => <li key={href} id={`${listId}-${index}`} role="option" aria-selected={index === active}
        onPointerDown={(event) => event.preventDefault()} onClick={() => go(href)} onPointerMove={() => setActive(index)}
        className={`flex min-h-8 cursor-pointer items-center gap-2 px-3 py-1 text-[13px] pointer-coarse:min-h-11 ${index === active ? "bg-card-hover" : ""}`}>
        {item ? <>
          <ItemIcon icon={item.icon} quality={item.itemQuality} />
          <span className={`min-w-0 ${getItemQualityClass(item.itemQuality)}`}><ItemName>{item.name}</ItemName></span><Rank value={item.qualityRank} />
          <span className="ml-auto pl-3 text-xs"><Money value={item.price} /></span>
        </> : recipe && <>
          <ItemIcon icon={recipe.icon} fallback={professionIcon(recipe.professionName)} />
          <span className="min-w-0"><ItemName>{recipe.name}</ItemName></span>
          <span className="ml-auto pl-3 text-xs text-muted">{professionShortName(recipe.professionName)} recipe</span>
        </>}
      </li>)}
      {options.length === 0 && <li role="option" aria-selected={false} aria-disabled="true" className="px-3 py-2 text-[13px] text-muted">
        {!current ? "Searching…" : current.result ? `Nothing named “${query}”` : "Search failed. Press Enter to open the market instead."}
      </li>}
    </ul>
  </div>;
}
