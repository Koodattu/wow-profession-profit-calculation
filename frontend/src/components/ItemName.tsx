const MIN_START = 6;
const MAX_END = 13;

/** Index of the space before the last words, which stay visible when a name is shortened. Null when the name is too short to split. */
export function nameEnd(name: string): number | null {
  let end: number | null = null;
  for (let space = name.lastIndexOf(" "); space >= MIN_START; space = name.lastIndexOf(" ", space - 1)) {
    if (end !== null && name.length - space - 1 > MAX_END) break;
    if (name[space + 1] !== "-") end = space;
  }
  return end;
}

/** A name that shortens in the middle when space runs out, because similar items differ at the end. */
export default function ItemName({ children: name }: { children: string }) {
  const split = nameEnd(name);
  return split === null ? <span className="block truncate">{name}</span>
    : <span className="item-name"><span>{name.slice(0, split)}</span>{" "}<span>{name.slice(split + 1)}</span></span>;
}
