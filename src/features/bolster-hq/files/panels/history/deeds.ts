import {
  type FileAccess,
  type FileEvent,
  type GivenRole,
  type HqFile,
  titleOf,
} from "../../types";
import { listOf } from "../people";
import type { ColumnDeed } from "../../database/api";
import {
  type CellChange,
  cellsDeed,
  columnsDeed,
  type DatabaseWords,
  putBackDeed,
  type RowPutBack,
  rowPutBackDeed,
} from "./databaseDeeds";
import type { Counts } from "./goBackWords";

interface Shared {
  access?: FileAccess | null;
  everyone?: GivenRole;
  people?: Record<string, GivenRole | null>;
  ownerId?: string;
}

const MAY: Record<GivenRole, string> = {
  viewer: "view",
  commenter: "comment on",
  editor: "edit",
};

/**
 * What someone did with a file, as the rest of a sentence that starts with them.
 *
 * @param files those this person can see. A folder they cannot is never named.
 * @param data the columns and words of the database it is, or is a row of
 */
export function deedOf(
  event: FileEvent,
  files: Record<string, HqFile>,
  nameOf: (id: string) => string,
  data?: DatabaseWords,
): string {
  const { detail, title } = event;
  const isRow = title !== undefined;
  const it = isRow ? `“${title || "Untitled"}”` : "it";
  const place = (id: unknown) => {
    if (!id) return "Files";
    const folder = files[String(id)];
    return folder ? titleOf(folder) : "a folder you cannot open";
  };
  switch (event.kind) {
    case "created":
      return isRow ? `added ${it}` : "created it";
    case "uploaded":
      return `uploaded ${it}`;
    case "trashed":
      return `moved ${it} to the trash`;
    case "untrashed":
      return `took ${it} out of the trash`;
    case "cells":
      return cellsDeed(detail.cells as CellChange[], isRow ? it : null, data);
    case "columns":
      return columnsDeed(detail.columns as ColumnDeed[]);
    case "putBack":
      return "rows" in detail
        ? putBackDeed(detail as unknown as Counts & { before: string })
        : rowPutBackDeed(detail as unknown as RowPutBack, data);
    case "renamed":
      if (isRow)
        return detail.from
          ? `renamed “${detail.from}” to “${detail.to || "Untitled"}”`
          : `named a row “${detail.to}”`;
      return detail.from
        ? `renamed it from “${detail.from}” to “${detail.to || "Untitled"}”`
        : `named it “${detail.to}”`;
    case "moved":
      return `moved ${it} from ${place(detail.from)} to ${place(detail.to)}`;
    case "shared":
      return (
        listOf(sharedDeeds(detail as Shared, nameOf, it)) || `shared ${it}`
      );
  }
}

function sharedDeeds(
  { access, everyone, people = {}, ownerId }: Shared,
  nameOf: (id: string) => string,
  it: string,
) {
  const deeds: string[] = [];
  if (access === "private") deeds.push(`made ${it} private`);
  if (access === "public")
    deeds.push(
      everyone && everyone !== "editor"
        ? `let everyone ${MAY[everyone]} ${it}`
        : `made ${it} public`,
    );
  if (access === null) deeds.push(`made ${it} the same as its folder`);
  if (access === undefined && everyone)
    deeds.push(`let everyone ${MAY[everyone]} ${it}`);
  const who = (role: GivenRole | null) =>
    Object.keys(people)
      .filter((id) => people[id] === role)
      .map(nameOf);
  for (const role of ["editor", "commenter", "viewer"] as const)
    if (who(role).length > 0)
      deeds.push(`let ${listOf(who(role))} ${MAY[role]} ${it}`);
  if (who(null).length > 0) deeds.push(`took ${listOf(who(null))} off ${it}`);
  if (ownerId)
    deeds.push(
      `made ${nameOf(ownerId)} ${it === "it" ? "its owner" : `the owner of ${it}`}`,
    );
  return deeds;
}
