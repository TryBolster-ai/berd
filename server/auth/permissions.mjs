/* What a person may do for the whole company. `role` on a person is their job
   title and grants nothing.

   HQ used to have no permissions at all: anyone signed in could publish a mod for
   everyone. An admin now decides who may change what everybody sees. */
export const PERMISSIONS = {
  admin: "Everything, and deciding who may do what",
  sidebar: "Change the sidebar everyone sees",
  "mods.build": "Build mods and try them on their own screen",
  "mods.install": "Publish mods, and turn them on, off or back, for everyone",
};

/** What someone new may do. A mod they build runs only for them. */
export const FIRST_PERMISSIONS = ["mods.build"];

/** Only permissions HQ knows, each once. */
export const cleanPermissions = (list) =>
  Object.keys(PERMISSIONS).filter(
    (p) => Array.isArray(list) && list.includes(p),
  );

export const may = (person, permission) => {
  const has = person?.permissions ?? [];
  return has.includes("admin") || has.includes(permission);
};

/**
 * Makes the first person who joined the admin when there is none, so that a
 * workspace from before permissions existed is not left with nobody who can give
 * them out.
 *
 * When someone first signed in counts too. Older versions saved everyone again
 * with each change, which gave all people the same day of joining, and the admin
 * would have been whoever comes first in the alphabet.
 */
export async function ensureAdmin(db) {
  const joined = (p) =>
    [p.created_at, p.signed_in_at].filter(Boolean).sort()[0];
  const people = (
    await db.queryAll(
      `SELECT id, permissions_json, created_at,
         (SELECT MIN(created_at) FROM sso_identities WHERE user_id = users.id) AS signed_in_at
       FROM users ORDER BY id ASC`,
    )
  ).sort((a, b) => (joined(a) ?? "~").localeCompare(joined(b) ?? "~"));
  if (people.length === 0) return;
  const of = (p) =>
    p.permissions_json ? JSON.parse(p.permissions_json) : FIRST_PERMISSIONS;
  if (people.some((p) => of(p).includes("admin"))) return;
  await db.exec("UPDATE users SET permissions_json = ? WHERE id = ?", [
    JSON.stringify(cleanPermissions(["admin", ...of(people[0])])),
    people[0].id,
  ]);
}
