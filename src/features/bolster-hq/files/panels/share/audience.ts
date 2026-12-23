import {
  FILE_ROLES,
  type FileAccess,
  type FilePeople,
  type FileRole,
  type GivenRole,
  type HqFile,
  type ShareChange,
  titleOf,
} from "../../types";

/* Who can use a file, and why. The server answers with everyone it adds up to; this
   finds out where each of them comes from, by asking the same of the folders above. */

/** A folder the file takes its people from, the nearest first. */
export interface Above {
  file: HqFile;
  audience: FilePeople;
}

export interface Member {
  personId: string;
  role: FileRole;
  /** What they were given on this file itself, which can be changed here. */
  own: GivenRole | null;
  /** What they have anyway, from above. Nobody can have less than that here. */
  inherited: FileRole | null;
  /** The folder that gives it. */
  from: HqFile | null;
}

const rank = (role: FileRole | null) => (role ? FILE_ROLES.indexOf(role) : -1);
export const isMore = (a: FileRole | null, b: FileRole | null) =>
  rank(a) > rank(b);

/** The folders whose people this file follows, as far as this person can see. */
export function foldersAbove(
  file: HqFile,
  files: Record<string, HqFile>,
): HqFile[] {
  const out: HqFile[] = [];
  for (
    let at: HqFile | undefined = file;
    at && at.access === null && !out.includes(at);
    at = files[at.parentId ?? ""]
  )
    out.push(at);
  const last = out.at(-1);
  const top = last && files[last.parentId ?? ""];
  return [...out.slice(1), ...(top ? [top] : [])];
}

/** Everyone with a role on the file: its owner, then by what they may do. */
export function membersOf(
  file: HqFile,
  audience: FilePeople,
  above: Above[],
  nameOf: (id: string) => string,
): Member[] {
  const roleIn = (at: Above | undefined, id: string) =>
    at?.audience.people.find((p) => p.personId === id)?.role ?? null;
  return audience.people
    .map(({ personId, role }) => {
      const inherited = roleIn(above[0], personId);
      // The highest folder that still has them is where they were added.
      let from: HqFile | null = null;
      for (const folder of above) {
        if (!roleIn(folder, personId)) break;
        from = folder.file;
      }
      const own =
        role !== "owner" && isMore(role, inherited)
          ? (role as GivenRole)
          : null;
      return { personId, role, own, inherited, from };
    })
    .sort(
      (a, b) =>
        Number(b.personId === file.ownerId) -
          Number(a.personId === file.ownerId) ||
        rank(b.role) - rank(a.role) ||
        nameOf(a.personId).localeCompare(nameOf(b.personId)),
    );
}

/** Why someone can use the file who was not added to it here. */
export function reasonOf(
  member: Member,
  file: HqFile,
  brainOf: (file: HqFile) => { name: string; memberIds: string[] } | null,
): string | null {
  const { personId, inherited, from, own } = member;
  if (personId === file.ownerId || !inherited) return null;
  if (from?.ownerId === personId) return `Owns ${titleOf(from)}`;
  if (own) return null;
  const brain = brainOf(from ?? file);
  if (brain?.memberIds.includes(personId))
    return `From the company brain ${brain.name}`;
  return from ? `From ${titleOf(from)}` : null;
}

export type Setting = "same" | FileAccess;

/** Whether the file is as open as something above it, or by itself. */
export const followsAbove = (file: HqFile) =>
  file.access === null &&
  Boolean(file.parentId || file.brain || file.isInFolder);

/** Which of the choices is on. At the top, without one, a file is public. */
export const settingOf = (file: HqFile): Setting =>
  file.access ?? (followsAbove(file) ? "same" : "public");

/** What puts a change back as it was, and touches nothing else. */
export function undoOf(
  change: ShareChange,
  file: HqFile,
  members: Member[],
): ShareChange {
  const undo: ShareChange = {};
  if (change.access !== undefined || change.everyone) {
    undo.access = file.access;
    if (file.access === "public" && file.everyone)
      undo.everyone = file.everyone;
  }
  if (change.people)
    undo.people = Object.fromEntries(
      Object.keys(change.people).map((id) => [
        id,
        members.find((m) => m.personId === id)?.own ?? null,
      ]),
    );
  return undo;
}
