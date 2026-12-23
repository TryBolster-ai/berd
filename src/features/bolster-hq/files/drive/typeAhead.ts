import type { HqFile } from "../types";

/** Letters closer together than this are one word. */
const PAUSE_MS = 800;
let word = "";
let last = 0;

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Typing the start of a name goes to that file, as in Finder, Explorer and Drive. The
 * same letter again goes on to the next one that starts with it.
 *
 * @param at the time, for tests
 */
export function typeAhead(
  files: HqFile[],
  active: HqFile | null,
  key: string,
  at = Date.now(),
): HqFile | null {
  word = at - last < PAUSE_MS ? word + plain(key) : plain(key);
  last = at;
  const isRepeated = [...word].every((letter) => letter === word[0]);
  const start = isRepeated ? word[0] : word;
  const from = active ? files.indexOf(active) : -1;
  // A longer word may still be the file they are on.
  const first = isRepeated ? from + 1 : Math.max(0, from);
  const order = [...files.slice(first), ...files.slice(0, first)];
  return order.find((f) => plain(f.title).startsWith(start)) ?? null;
}
