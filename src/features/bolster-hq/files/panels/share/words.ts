import type { FileRole, GivenRole, HqFile, ShareChange } from "../../types";
import { listOf } from "../people";

export const ROLE_WORDS: Record<FileRole, string> = {
  viewer: "Can view",
  commenter: "Can comment",
  editor: "Can edit",
  owner: "Owner",
};
export const GIVEN: GivenRole[] = ["viewer", "commenter", "editor"];

const MAY: Record<GivenRole, string> = {
  viewer: "view",
  commenter: "comment on",
  editor: "edit",
};

export const everyoneMay = (role: GivenRole | null) =>
  role
    ? `Everyone in the company can ${MAY[role]} it`
    : "Only the people added to it can open it";

/** What a change did, in one sentence. */
export function changeWords(
  change: ShareChange,
  file: HqFile,
  sameAs: string,
  nameOf: (id: string) => string,
): string {
  if (change.access === null) return `Same as ${sameAs} again`;
  if (change.access === "private") return "Only the people added can open it";
  if (change.access === "public" || change.everyone)
    return everyoneMay(change.everyone ?? file.everyone ?? "editor");
  const people = Object.entries(change.people ?? {});
  const names = listOf(people.map(([id]) => nameOf(id)));
  const role = people[0]?.[1];
  return role
    ? `${names} can ${MAY[role]} it`
    : `${names} ${people.length === 1 ? "was" : "were"} taken off`;
}
