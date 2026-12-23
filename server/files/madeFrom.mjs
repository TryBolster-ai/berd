import { atLeast, showsMore } from "./access.mjs";

/* Where something that is made from a file goes, and who it is for: a copy, an old
   office file as a new one, a template. */

/** Beside the file, or at the top when this person cannot put anything there. */
export const besides = (file, access, userId) =>
  file.parent_id && atLeast(access.roleOf(userId, file.parent_id), "editor")
    ? file.parent_id
    : null;

/**
 * The setting for it: only for this person when the folder it goes in is for anyone who
 * could not see the first one, and otherwise for whoever that folder is for. Known
 * before it is made, because everyone used to hear of a private copy and could open it
 * until it was closed.
 */
export async function accessIn(lookup, userId, file, parentId) {
  const from = await lookup.accessTo(await lookup.withParents(file.id));
  const parents = parentId ? await lookup.withParents(parentId) : [];
  const made = { id: "new", parent_id: parentId, owner_id: userId };
  const to = await lookup.accessTo([made, ...parents]);
  return showsMore(from.audience(file.id), to.audience(made.id), userId)
    ? "private"
    : null;
}
