import type { Metadata } from "next";
import { Suspense } from "react";
import ItemsClient from "./ItemsClient";

export const metadata: Metadata = { title: "Market" };

export default function ItemsPage() {
  return <Suspense fallback={<p role="status" className="text-muted">Loading market…</p>}><ItemsClient /></Suspense>;
}
