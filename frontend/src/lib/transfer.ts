import { FOREVER } from "./game";

const PREFIX = "copper1.";
const GAME = FOREVER ? "forever" : "retail";
const MAX_LENGTH = 100_000;

export interface Transfer { watched: unknown[]; plan: unknown[] }
export type TransferProblem = "damaged" | "other-game";

/** Everything saved in this browser as one line of text. */
export function writeTransfer({ watched, plan }: Transfer): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ game: GAME, watched, plan }));
  return PREFIX + btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** The lists are cleaned where they are saved, since anyone can write a code. */
export function readTransfer(code: string): Transfer | TransferProblem {
  const text = code.replace(/\s/g, "");
  if (!text.startsWith(PREFIX) || text.length > MAX_LENGTH) return "damaged";
  try {
    const binary = atob(text.slice(PREFIX.length).replaceAll("-", "+").replaceAll("_", "/"));
    const { game, watched, plan } = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)))) as { game?: unknown } & Partial<Transfer>;
    if (!Array.isArray(watched) || !Array.isArray(plan)) return "damaged";
    return game === GAME ? { watched, plan } : "other-game";
  } catch {
    return "damaged";
  }
}
