"use client";

export default function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange(next: T): void;
}) {
  return <div role="group" aria-label={label} className="segmented">
    {options.map(([key, name]) => <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>{name}</button>)}
  </div>;
}
