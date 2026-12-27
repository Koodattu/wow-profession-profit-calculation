import { coins, compactGold, groupDigits } from "@/lib/money";

export default function Money({ value, signed = false, compact = false, className = "" }: {
  value: number | null | undefined;
  /** Colours profit green and loss red, with a plus sign. */
  signed?: boolean;
  compact?: boolean;
  className?: string;
}) {
  if (value == null) return <span className="text-muted">–</span>;
  const tone = signed ? value > 0 ? "text-positive" : value < 0 ? "text-negative" : "" : "";
  const sign = value < 0 ? "−" : signed && value > 0 ? "+" : "";
  const parts: Array<[string, string]> = compact ? [[compactGold(Math.abs(value)), "g"]] : coins(value).map(([amount, unit]) => [groupDigits(amount), unit]);
  return <span className={`money ${tone} ${className}`}>
    {sign}{parts.map(([amount, unit], index) => <span key={unit}>{index > 0 && " "}{amount}<i className={unit}>{unit}</i></span>)}
  </span>;
}
