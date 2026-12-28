"use client";

import { useId, useRef, useState } from "react";
import { craftPlan, useCraftPlan } from "@/lib/craft-plan";
import { FOREVER } from "@/lib/game";
import { readTransfer, writeTransfer } from "@/lib/transfer";
import { useWatchlist, watchlist } from "@/lib/watchlist";

const PROBLEMS = {
  damaged: "This code is not complete. Copy all of it and try again.",
  "other-game": `This code is from ${FOREVER ? "retail" : "WoW Forever"}. Switch the game at the top to use it.`,
};

/** Carries the watchlist and the craft plan to another browser as a line of text. */
export default function TransferButton() {
  const { items } = useWatchlist();
  const { entries } = useCraftPlan();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [pasted, setPasted] = useState("");
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const code = writeTransfer({ watched: items, plan: entries });
  const empty = items.length + entries.length === 0;

  async function copy() {
    try { await navigator.clipboard.writeText(code); setMessage({ text: "Code copied." }); }
    catch { setMessage({ text: "Your browser did not allow copying. Select the code and copy it.", bad: true }); }
  }
  function add() {
    const transfer = readTransfer(pasted);
    if (typeof transfer === "string") { setMessage({ text: PROBLEMS[transfer], bad: true }); return; }
    watchlist.merge(transfer.watched);
    craftPlan.merge(transfer.plan);
    setPasted("");
    setMessage({ text: "Added to your watchlist and craft plan." });
  }

  return <>
    <button type="button" className="button min-h-7 pointer-coarse:min-h-11" aria-haspopup="dialog" onClick={() => { setMessage(null); dialog.current?.showModal(); }}>Other devices</button>
    <dialog ref={dialog} aria-labelledby={titleId} className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-md border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/60">
      <div className="panel-head"><h2 id={titleId} className="mr-auto">Use your lists on another device</h2>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>Close</button></div>
      <div className="grid gap-4 p-3 text-[13px]">
        <label className="grid gap-1.5">Copy this code and paste it into the same box on the other device.
          <textarea readOnly value={empty ? "" : code} placeholder="Your watchlist and craft plan are empty." rows={3} onFocus={(event) => event.target.select()} className="w-full rounded border border-border bg-background p-2 font-mono text-xs break-all" /></label>
        <button type="button" className="button justify-center" disabled={empty} onClick={() => void copy()}>Copy code</button>
        <label className="grid gap-1.5 border-t border-border pt-3">Code from another device
          <textarea value={pasted} rows={3} onChange={(event) => { setPasted(event.target.value); setMessage(null); }} className="w-full rounded border border-border bg-background p-2 font-mono text-xs break-all" /></label>
        <button type="button" className="button button-primary justify-center" disabled={!pasted.trim()} onClick={add}>Add to my lists</button>
        {message && <p role={message.bad ? "alert" : "status"} className={message.bad ? "text-negative" : "text-positive"}>{message.text}</p>}
      </div>
    </dialog>
  </>;
}
