import type { Metadata } from "next";
import { Suspense } from "react";
import TimingClient from "./TimingClient";

export const metadata: Metadata = { title: "Timing" };

export default function TimingPage() {
  return <Suspense><TimingClient /></Suspense>;
}
