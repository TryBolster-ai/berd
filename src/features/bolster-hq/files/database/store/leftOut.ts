import type { LeftOut } from "../api";
import type { Column } from "../model";

/** What is missing from a column after it got another type, for the person who did that.
    Null when nothing is.
    @param column as it was before */
export function leftOutSaid(
  column: Pick<Column, "name" | "type">,
  { names, rows }: LeftOut,
) {
  const many = (count: number, one: string, more: string) =>
    count === 1 ? `1 ${one}` : `${count} ${more}`;
  const said: string[] = [];
  if (names > 0) {
    const isNames = ["relation", "files"].includes(column.type);
    const what = isNames
      ? many(names, "name was", "names were")
      : `What ${many(names, "cell", "cells")} worked out from private rows was`;
    const them = isNames && names > 1 ? "them" : "it";
    said.push(
      `${what} left out of “${column.name}”. Not everyone who can open this database may see ${them}.`,
    );
  }
  if (rows > 0)
    said.push(
      `“${column.name}” looks empty in ${many(rows, "private row", "private rows")}, so that the words there are no option for everyone.`,
    );
  return said.join(" ") || null;
}
