"use client";

import { useEffect, useRef, useState } from "react";

const MIN_START = 3;
const MAX_END = 20;
/** Words that say nothing next to the cut. */
const JOINERS = new Set(["-", "of", "the", "and", "for", "in", "to", "with"]);

/** The start without a joining word, a dash or a one or two letter scrap of the word it was cut in. */
function tidyStart(name: string, length: number): string {
  const words = name.slice(0, length).trimEnd().split(" ");
  const cutInWord = name[length] !== " " && name[length - 1] !== " ";
  if (words.length > 1 && cutInWord && words.at(-1)!.length < 3) words.pop();
  while (words.length > 1 && JOINERS.has(words.at(-1)!)) words.pop();
  return words.join(" ");
}

/** Shortens a name in the middle, because similar items differ at the end: "Thalassian Compet… Plate Dunkers". */
export function shortenName(name: string, fits: (text: string) => boolean): string {
  let end = "";
  for (let space = name.lastIndexOf(" "); space >= MIN_START && name.length - space - 1 <= MAX_END; space = name.lastIndexOf(" ", space - 1)) {
    const words = name.slice(space + 1);
    if (!fits(`${name.slice(0, MIN_START)}… ${words}`)) break;
    if (!JOINERS.has(words.split(" ", 1)[0])) end = words;
  }
  if (end) {
    let length = name.length - end.length - 1;
    while (length > MIN_START && !fits(`${tidyStart(name, length)}… ${end}`)) length--;
    return `${tidyStart(name, length)}… ${end}`;
  }
  // Not even the last word fits, so keep a piece of both ends.
  let kept = name.length - 1;
  const cut = () => `${name.slice(0, Math.ceil(kept / 2)).trimEnd()}…${name.slice(name.length - Math.floor(kept / 2)).trimStart()}`;
  while (kept > 2 && !fits(cut())) kept--;
  return cut();
}

let canvas: CanvasRenderingContext2D | null = null;

/** An item or recipe name that shortens in the middle when its space runs out. */
export default function ItemName({ children: name }: { children: string }) {
  const full = useRef<HTMLSpanElement>(null);
  const [shortened, setShortened] = useState<{ name: string; text: string } | null>(null);

  useEffect(() => {
    const element = full.current!;
    let active = true;
    function measure() {
      if (!active) return;
      if (element.scrollWidth <= element.clientWidth) return setShortened(null);
      canvas ??= document.createElement("canvas").getContext("2d")!;
      // The combined "font" value is empty while the page uses fixed-width numbers.
      const { fontWeight, fontSize, fontFamily } = getComputedStyle(element);
      canvas.font = `${fontWeight} ${fontSize} ${fontFamily}`;
      const text = shortenName(name, (text) => canvas!.measureText(text).width <= element.clientWidth);
      setShortened((current) => current?.name === name && current.text === text ? current : { name, text });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    void document.fonts?.ready.then(measure);
    return () => { active = false; observer.disconnect(); };
  }, [name]);

  const text = shortened?.name === name ? shortened.text : null;
  // The full name stays in place unseen: it holds the width, and it is what gets copied and read aloud.
  return <span className="item-name">
    <span ref={full} data-shortened={text !== null || undefined}>{name}</span>
    {text !== null && <span aria-hidden="true">{text}</span>}
  </span>;
}
