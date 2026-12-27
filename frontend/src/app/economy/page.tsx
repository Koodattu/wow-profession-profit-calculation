import type { Metadata } from "next";
import { Suspense } from "react";
import EconomyClient from "./EconomyClient";

export const metadata: Metadata = { title: "Economy" };

export default function EconomyPage() {
  return <Suspense><EconomyClient /></Suspense>;
}
