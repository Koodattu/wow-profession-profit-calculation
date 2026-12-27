"use client";

import { useRecipeValuation } from "@/features/recipe-valuation";
import type { HistoryRange } from "@/lib/time-ranges";
import { updateHistoryQuery, useHistoryRange, useLinkedHistoryRealm } from "@/lib/history-view";
import RecipeClient from "./RecipeClient";
import NotFound from "@/app/not-found";

interface Props {
  recipeId: number;
  returnTo?: string;
}

export default function RecipeDetailClient({ recipeId, returnTo }: Props) {
  const linked = useLinkedHistoryRealm(true);
  const { range, setRange } = useHistoryRange(true);
  if (linked.pending) return <p role="status" className="text-muted">Loading the linked realm…</p>;
  if (linked.invalid) return <div className="text-muted"><p>The realm in this link is unavailable. Pick a realm at the top to continue.</p>
    {linked.realm.status === "ready" && <button type="button" onClick={() => updateHistoryQuery({ realm: null })} className="button mt-3">Use selected realm</button>}
  </div>;
  return <RecipeDetailContent recipeId={recipeId} returnTo={returnTo} historyRange={range} setHistoryRange={setRange} />;
}

function RecipeDetailContent({ recipeId, returnTo, historyRange, setHistoryRange }: Props & {
  historyRange: HistoryRange;
  setHistoryRange(range: HistoryRange): void;
}) {
  const valuation = useRecipeValuation(recipeId, historyRange);

  if (valuation.status === "not-found") return <NotFound />;

  if (valuation.status === "loading") {
    return <p className="text-muted" role="status">Loading recipe prices…</p>;
  }

  if (valuation.status === "selection-required") {
    return <p className="text-muted">Pick your realm at the top to value this recipe.</p>;
  }

  if (!valuation.recipe && valuation.status === "error") {
    return <div role="alert"><p className="text-muted">Recipe prices did not load.</p><button type="button" onClick={valuation.retry} className="button mt-3">Retry recipe</button></div>;
  }

  if (!valuation.recipe) {
    return <p className="text-muted">This recipe has no prices.</p>;
  }

  return (
    <>
      {valuation.status === "refresh-error" && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-negative" role="alert">
          <p>Prices did not refresh. Showing the last loaded prices.</p>
          <button type="button" onClick={valuation.retry} className="button">Retry recipe</button>
        </div>
      )}
      <RecipeClient
        recipe={valuation.recipe}
        returnTo={returnTo}
        historyRange={historyRange}
        onHistoryRangeChange={setHistoryRange}
        history={valuation.history}
        historyLoading={valuation.historyLoading}
        historyFailed={valuation.historyFailed}
        onRetryHistory={valuation.retryHistory}
      />
    </>
  );
}
