import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FOREVER } from "@/lib/game";
import TimingClient from "./TimingClient";

export const metadata: Metadata = { title: "Timing" };

export default function TimingPage() {
  // A new game needs a month of hourly prices before its weeks have a pattern.
  if (FOREVER) notFound();
  return <Suspense><TimingClient /></Suspense>;
}
