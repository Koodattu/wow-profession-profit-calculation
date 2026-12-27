import type { Metadata } from "next";
import { Suspense } from "react";
import FlippingClient from "./FlippingClient";

export const metadata: Metadata = { title: "Flips" };

export default function FlippingPage() {
  return <Suspense fallback={<p className="text-muted" role="status">Loading flips…</p>}><FlippingClient /></Suspense>;
}
