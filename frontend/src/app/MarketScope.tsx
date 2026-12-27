"use client";

import { Fragment, type ReactNode } from "react";
import { FOREVER, readHouse } from "@/lib/game";
import { useSelectedRealm } from "@/lib/selected-realm";

/** Everything on a Forever page belongs to one auction house, so picking another one starts the page over. */
export default function MarketScope({ children }: { children: ReactNode }) {
  const { selectedId } = useSelectedRealm();
  return <Fragment key={FOREVER ? selectedId ?? readHouse() : "eu"}>{children}</Fragment>;
}
