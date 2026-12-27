"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const WIDTH = 300;

/** In-game style tooltip on a word. Opens on hover, focus and tap, and never clips inside scrolling tables. */
export default function Hint({ children, tip, title, underline = true }: { children: ReactNode; tip: ReactNode; title?: string; underline?: boolean }) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  function open() {
    const box = anchor.current?.getBoundingClientRect();
    if (!box) return;
    const left = Math.max(8, Math.min(box.left, window.innerWidth - WIDTH - 8));
    setPlace(box.bottom > window.innerHeight * 0.7 ? { left, bottom: window.innerHeight - box.top + 6 } : { left, top: box.bottom + 6 });
  }
  return <span ref={anchor} tabIndex={0} aria-describedby={place ? id : undefined} className={underline ? "hint" : "cursor-help"}
    onPointerEnter={open} onPointerLeave={() => setPlace(null)} onFocus={open} onBlur={() => setPlace(null)}
    onKeyDown={(event) => { if (event.key === "Escape") setPlace(null); }}>
    {children}
    {place && createPortal(<span id={id} role="tooltip" className="game-tip" style={place}>{title && <strong>{title}</strong>}{tip}</span>, document.body)}
  </span>;
}
