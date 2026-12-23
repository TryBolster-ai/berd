import {
  type FileAccess,
  type FileEvent,
  type GivenRole,
  type HqFile,
  titleOf,
} from "../../types";
import { listOf } from "../people";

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
 */
export function deedOf(
  event: FileEvent,
  files: Record<string, HqFile>,
  nameOf: (id: string) => string,
): string {
  const { detail } = event;
  const place = (id: unknown) => {
    if (!id) return "Files";
    const folder = files[String(id)];
    return folder ? titleOf(folder) : "a folder you cannot open";
  };
  switch (event.kind) {
    case "created":
      return "created it";
    case "uploaded":
      return "uploaded it";
    case "trashed":
      return "moved it to the trash";
    case "untrashed":
      return "took it out of the trash";
    case "renamed":
      return detail.from
        ? `renamed it from “${detail.from}” to “${detail.to || "Untitled"}”`
        : `named it “${detail.to}”`;
    case "moved":
      return `moved it from ${place(detail.from)} to ${place(detail.to)}`;
    case "shared":
      return listOf(sharedDeeds(detail as Shared, nameOf)) || "shared it";
  }
}

function sharedDeeds(
  { access, everyone, people = {}, ownerId }: Shared,
  nameOf: (id: string) => string,
) {
  const deeds: string[] = [];
  if (access === "private") deeds.push("made it private");
  if (access === "public")
    deeds.push(
      everyone && everyone !== "editor"
        ? `let everyone ${MAY[everyone]} it`
        : "made it public",
    );
  if (access === null) deeds.push("made it the same as its folder");
  if (access === undefined && everyone)
    deeds.push(`let everyone ${MAY[everyone]} it`);
  const who = (role: GivenRole | null) =>
    Object.keys(people)
      .filter((id) => people[id] === role)
      .map(nameOf);
  for (const role of ["editor", "commenter", "viewer"] as const)
    if (who(role).length > 0)
      deeds.push(`let ${listOf(who(role))} ${MAY[role]} it`);
  if (who(null).length > 0) deeds.push(`took ${listOf(who(null))} off it`);
  if (ownerId) deeds.push(`made ${nameOf(ownerId)} its owner`);
  return deeds;
}
