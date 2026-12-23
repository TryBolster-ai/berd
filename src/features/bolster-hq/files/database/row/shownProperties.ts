import type { HqFile } from "../../types";
import { type Column, isEmpty, TITLE, type World } from "../model";

/** Up to this many are always there, so that a small database hides nothing. */
const ALWAYS = 8;

/** What stands above the text of a row. In a database with many columns, those that are
    empty wait behind a button, so that the text is not pushed off the screen. */
export function shownProperties(
  row: HqFile,
  columns: Column[],
  world: World<HqFile>,
) {
  const own = columns.filter((c) => c.id !== TITLE);
  if (own.length <= ALWAYS) return { shown: own, empty: [] };
  const isBlank = (c: Column) =>
    c.type !== "checkbox" && isEmpty(world.value(row, c));
  const filled = own.filter((c) => !isBlank(c));
  const room = Math.max(0, ALWAYS - filled.length);
  const kept = new Set([...filled, ...own.filter(isBlank).slice(0, room)]);
  return {
    shown: own.filter((c) => kept.has(c)),
    empty: own.filter((c) => !kept.has(c)),
  };
}
