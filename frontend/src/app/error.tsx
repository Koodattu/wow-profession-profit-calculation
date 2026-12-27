"use client";

import Link from "next/link";

export default function PageError({ retry }: { retry: () => void }) {
  return <div className="panel max-w-xl p-5" role="alert">
    <h1 className="page-title">This page did not load</h1>
    <p className="mt-2 text-sm text-muted">Try again in a moment.</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" onClick={retry} className="button button-primary">Retry page</button>
      <Link href="/items" className="button">Back to market</Link>
    </div>
  </div>;
}
