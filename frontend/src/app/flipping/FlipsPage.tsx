import type { ReactNode } from "react";
import { sellRateText } from "@/lib/sales";

export const percent = (value: number) => `${Math.round(value * 100)}%`;
export const whole = (value: number) => Math.round(value).toLocaleString("en-GB");
export const Unknown = () => <span className="text-muted">–</span>;

export function FlipsPage({ head, children }: { head: ReactNode; children: ReactNode }) {
  return <div className="panel fill-page fit-page"><div className="panel-head">{head}</div>{children}</div>;
}

export function SellRateCell({ value }: { value: number | null | undefined }) {
  return <td className="num">{value == null ? <Unknown /> : sellRateText(value)}</td>;
}
