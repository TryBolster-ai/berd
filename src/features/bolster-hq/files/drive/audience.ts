import {
  FILE_ROLES,
  type FilePeople,
  type FileRole,
  type GivenRole,
  type HqFile,
} from "../types";

/* Who can open a file, and what a move does to that. The server works out the same
   thing and has the last word, see server/files/access.mjs. This is only to tell
   people beforehand. */

export interface Audience {
  everyone: GivenRole | null;
  people: ReadonlyMap<string, FileRole>;
}

/** At the top, everyone in the company may edit. */
export const TOP: Audience = { everyone: "editor", people: new Map() };

export const audienceOf = ({ everyone, people }: FilePeople): Audience => ({
  everyone,
  people: new Map(people.map((p) => [p.personId, p.role])),
});

const rank = (role: FileRole | null | undefined) =>
  role ? FILE_ROLES.indexOf(role) : -1;

/**
 * Whether moving can change who opens a file at all. A file with a setting of its
 * own keeps it wherever it goes, and between two places that are open to everyone
 * in the same way nothing changes. Saves asking the server for each move.
 */
export const mayChange = (
  file: Pick<HqFile, "access" | "everyone">,
  to: GivenRole | null,
) => file.access === null && (file.everyone !== to || to === null);

/** Who can open a file after it moves: the people of its new folder, and those who
    were added to the file itself, who come along. */
export function afterMove(
  file: Pick<HqFile, "ownerId">,
  now: Audience,
  from: Audience,
  to: Audience,
): Audience {
  const people = new Map(to.people);
  for (const [id, role] of now.people) {
    const itsOwn =
      id === file.ownerId || rank(role) > rank(from.people.get(id));
    if (itsOwn && rank(role) > rank(people.get(id))) people.set(id, role);
  }
  return { everyone: to.everyone, people };
}

const ROLE_TEXT: Record<GivenRole, string> = {
  viewer: "Everyone will only be able to look at",
  commenter: "Everyone will only be able to look at and comment on",
  editor: "Everyone will be able to change",
};

const MOST_NAMES = 3;

/**
 * What changes, in sentences, or none when nobody gains or loses anything.
 *
 * @param people everyone in the company but admins, who can always open all files
 * @param it what the sentences are about: "it" or "them"
 */
export function describeChange(
  before: Audience,
  after: Audience,
  people: readonly { id: string; name: string }[],
  it: "it" | "them",
): string[] {
  const can = (a: Audience, id: string) =>
    a.everyone !== null || a.people.has(id);
  const who = (list: typeof people) =>
    list.length <= MOST_NAMES
      ? new Intl.ListFormat("en").format(list.map((p) => p.name))
      : `${list.length} people`;
  const gain = people.filter((p) => !can(before, p.id) && can(after, p.id));
  const lose = people.filter((p) => can(before, p.id) && !can(after, p.id));
  const out: string[] = [];
  if (gain.length)
    out.push(
      `${after.everyone && !before.everyone ? "Everyone" : who(gain)} will be able to open ${it}.`,
    );
  if (lose.length) out.push(`${who(lose)} will lose access to ${it}.`);
  if (before.everyone && after.everyone && before.everyone !== after.everyone)
    out.push(`${ROLE_TEXT[after.everyone]} ${it}.`);
  return out;
}
