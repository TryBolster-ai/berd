import { type Edit, moveIn, moveOut, newLine, tab } from "./editing";

/** What a key does in the text, or null when the browser knows best. */
export function editFor(
  e: { key: string; shiftKey: boolean; altKey: boolean; mod: boolean },
  text: string,
  selection: [number, number],
  unit: string,
): Edit | null {
  if (e.altKey) return null;
  if (e.mod) {
    if (e.key === "]") return moveIn(text, selection, unit);
    if (e.key === "[") return moveOut(text, selection, unit);
    return null;
  }
  if (e.key === "Tab")
    return e.shiftKey
      ? moveOut(text, selection, unit)
      : tab(text, selection, unit);
  if (e.key === "Enter" && !e.shiftKey) return newLine(text, selection, unit);
  return null;
}
