import type { HqFile } from "../../../types";
import type { RowGroup } from "../../model";
import { lastingId } from "../../store/ids";

/* A table from top to bottom as one list, because only the part on screen is drawn. */

export type Line =
  | { kind: "group"; key: string; group: RowGroup<HqFile>; isClosed: boolean }
  | { kind: "row"; key: string; row: HqFile; group?: string }
  | { kind: "add"; key: string; group?: string }
  | { kind: "totals"; key: string; rows: HqFile[] };

export type RowLine = Extract<Line, { kind: "row" }>;

/** A row with two tags is in two groups, so a line is not the same as a row. */
const lineKey = (row: HqFile, group?: string) =>
  group === undefined ? lastingId(row.id) : `${group}|${lastingId(row.id)}`;

export function linesOf(
  rows: HqFile[],
  groups: RowGroup<HqFile>[] | null,
  closed: string[],
  canAdd: boolean,
): Line[] {
  if (!groups)
    return [
      ...rows.map((row): Line => ({ kind: "row", key: lineKey(row), row })),
      ...(canAdd ? [{ kind: "add", key: "add" } as const] : []),
    ];
  return groups.flatMap((group): Line[] => {
    const isClosed = closed.includes(group.key);
    const head: Line = {
      kind: "group",
      key: `group:${group.key}`,
      group,
      isClosed,
    };
    if (isClosed) return [head];
    return [
      head,
      ...group.rows.map(
        (row): Line => ({
          kind: "row",
          key: lineKey(row, group.key),
          row,
          group: group.key,
        }),
      ),
      ...(canAdd
        ? [{ kind: "add", key: `add:${group.key}`, group: group.key } as const]
        : []),
      { kind: "totals", key: `totals:${group.key}`, rows: group.rows },
    ];
  });
}

export const rowLines = (lines: Line[]) =>
  lines.filter((l): l is RowLine => l.kind === "row");
