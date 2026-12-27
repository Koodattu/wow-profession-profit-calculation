import Link from "next/link";

export default function NotFound() {
  return <div className="panel max-w-xl p-5">
    <h1 className="page-title">Page not found</h1>
    <p className="mt-2 text-muted">The link may be old, or Copper does not know this item yet.</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <Link href="/items" className="button button-primary">Search the market</Link>
      <Link href="/professions" className="button">Browse professions</Link>
    </div>
  </div>;
}
