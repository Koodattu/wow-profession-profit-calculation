/** Signed percentage. Prices that multiply read better as a factor than as +1,240%. */
export function changeText(value: number, wholePercent = false): string {
  if (value >= 9) return `×${Math.round(value + 1).toLocaleString("en-GB")}`;
  const percent = value * 100;
  const digits = !wholePercent && Math.abs(percent) < 10 ? 1 : 0;
  const text = Math.abs(percent).toFixed(digits);
  return `${Number(text) === 0 ? "" : percent > 0 ? "+" : "−"}${text}%`;
}

export default function Change({ value, neutral = false }: { value: number | null | undefined; neutral?: boolean }) {
  if (value == null) return <span className="text-muted">–</span>;
  const tone = neutral ? "" : Math.abs(value) < 0.0005 ? "text-muted" : value > 0 ? "text-positive" : "text-negative";
  return <span className={tone}>{changeText(value)}</span>;
}
