/* Who may do what with a file.

   Files work like channels: public ones are open to everyone and private ones only
   to their people. A file without its own setting is as open as the file it is in,
   and at the top that means everyone may edit it. Admins may do everything. */

export const ROLES = ["viewer", "commenter", "editor", "owner"];
/** What can be given to someone. A file has one owner. */
export const GIVEN_ROLES = ROLES.slice(0, 3);

const rank = (role) => ROLES.indexOf(role ?? "");
export const atLeast = (role, needed) => rank(role) >= rank(needed);
const higher = (a, b) => (rank(a) >= rank(b) ? a : b);

/**
 * @param files rows of hq_files, with every file any of them is in
 * @param members rows of hq_file_members for those files
 * @param brains the company brain repositories, whose own members decide who sees
 *   the documents in them
 * @param isAdmin tells whether a person is an admin
 */
export function createAccess({ files, members, brains, isAdmin }) {
  const byId = new Map(files.map((f) => [f.id, f]));
  const given = new Map();
  for (const m of members)
    given.set(m.file_id, [...(given.get(m.file_id) ?? []), m]);
  const known = new Map();

  /** What a file gives everyone, and which people it gives more. */
  const audience = (id) => {
    const had = known.get(id);
    if (had) return had;
    const file = byId.get(id);
    // Set first, so that a loop in the data ends here instead of never.
    known.set(id, { everyone: null, people: new Map() });
    const base = openTo(file);
    const people = new Map(base.people);
    const give = (userId, role) =>
      people.set(userId, higher(role, people.get(userId)));
    for (const m of given.get(id) ?? []) give(m.user_id, m.role);
    give(file.owner_id, "owner");
    const out = { ...base, people };
    known.set(id, out);
    return out;
  };

  const openTo = (file) => {
    if (file.access === "public")
      return { everyone: file.everyone_role, people: new Map() };
    if (file.access === "private") return { everyone: null, people: new Map() };
    if (byId.has(file.parent_id)) return audience(file.parent_id);
    if (!file.parent_id && !file.brain_repo_id)
      return { everyone: "editor", people: new Map() };
    // Nobody but its owner, when what decided is gone. Opening it to everyone
    // could show what was private.
    const brain = brains.find((b) => b.id === file.brain_repo_id);
    return {
      everyone: brain && !brain.private ? "editor" : null,
      people: new Map((brain?.memberIds ?? []).map((id) => [id, "editor"])),
    };
  };

  const sharedRole = (userId, id) => {
    const { everyone, people } = audience(id);
    const role = higher(people.get(userId) ?? null, everyone);
    return rank(role) < 0 ? null : role;
  };

  const canSee = (id) => (userId) =>
    isAdmin(userId) || Boolean(sharedRole(userId, id));

  return {
    audience,
    isAdmin,
    /** Null when they may not even know about it. */
    roleOf: (userId, id) =>
      isAdmin(userId) ? "owner" : sharedRole(userId, id),
    /** Only an admin sees it, so it is kept out of their own lists. */
    onlyAsAdmin: (userId, id) => isAdmin(userId) && !sharedRole(userId, id),
    canSee,
    /** The first of these files that they may see, or null. */
    firstSeen: (ids) => (userId) =>
      ids.find((id) => canSee(id)(userId)) ?? null,
  };
}

/** Whether two audiences of a file let different people do different things. Owning
    counts as editing, because the owner of a folder also owns what is in it. */
export function audienceDiffers(a, b) {
  const can = ({ everyone, people }, id) =>
    Math.min(rank(higher(people.get(id), everyone)), rank("editor"));
  return (
    rank(a.everyone) !== rank(b.everyone) ||
    [...a.people.keys(), ...b.people.keys()].some(
      (id) => can(a, id) !== can(b, id),
    )
  );
}

/** Whether someone would own a file with the audience `after` who does not with
    `before`. */
export const makesOwner = (before, after) =>
  [...after.people].some(
    ([id, role]) => role === "owner" && before.people.get(id) !== "owner",
  );

/** Whether anyone could see a file with the audience `after` who cannot with `before`.
    `userId` can anyway. */
export const showsMore = (before, after, userId) =>
  !before.everyone &&
  (Boolean(after.everyone) ||
    [...after.people.keys()].some(
      (id) => id !== userId && !before.people.has(id),
    ));

/** The people who may see a file, when not everyone may who sees what it is in. */
export const onlyFor = (audience, around) =>
  showsMore(audience, around) ? [...audience.people.keys()] : null;

/** The setting of its own and the people that keep a file for an audience, wherever
    the file goes. A file has one owner, so whoever owned it only because of the folder
    it was in may still edit it. */
export const ownSetting = ({ everyone, people }, ownerId) => ({
  access: everyone ? "public" : "private",
  everyone: everyone ?? "editor",
  people: [...people]
    .filter(([id, role]) => id !== ownerId && !atLeast(everyone, role))
    .map(([id, role]) => [id, role === "owner" ? "editor" : role]),
});
