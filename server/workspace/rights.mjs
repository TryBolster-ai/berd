import {
  cleanPermissions,
  FIRST_PERMISSIONS,
  may,
} from "../auth/permissions.mjs";

/* Which changes to shared data need a permission. Everything else is open to
   whoever can see the item. */

const ITEM_KINDS = ["builtin", "mod", "link"];

/** Only http and https. Any other address could run code in everyone's HQ. The
    browser applies the same rule in apps/webAddress.ts. */
function isWebAddress(value) {
  try {
    const url = new URL(String(value));
    return ["https:", "http:"].includes(url.protocol) && !url.username;
  } catch {
    return false;
  }
}

/** What is wrong with a new sidebar item, whoever adds it. Its address and kind
    cannot be changed afterwards. */
export function sidebarProblem({ kind, url }) {
  if (!ITEM_KINDS.includes(kind))
    return "HQ does not know this kind of sidebar item";
  return kind === "link" && !isWebAddress(url)
    ? "That is not a web address"
    : null;
}

/** Why this person may not make this change, or null when they may. */
export function refusal(change, person) {
  const { collection } = change;
  const given = { ...change.value, ...change.set };
  const arranges =
    collection === "sidebarItems" ||
    (collection === "channels" && given.position != null);
  if (arranges && !may(person, "sidebar"))
    return "Only people who may change the sidebar can do this";
  if (collection === "people" && change.lists?.permissions)
    if (!may(person, "admin")) return "Only an admin can change permissions";
  return null;
}

/**
 * Why a change would leave the company without an admin, or take one away by
 * someone who is not one. Null when it would not.
 */
export function adminRefusal({ change, before, after }, actor, people) {
  if (change.collection !== "people" || !may(before, "admin")) return null;
  if (may(after, "admin")) return null;
  if (!may(actor, "admin")) return "Only an admin can remove an admin";
  return people.some((p) => p.id !== before.id && may(p, "admin"))
    ? null
    : "Someone has to be admin. Make another person admin first";
}

/** How a person's permissions are stored. Nothing stored means what someone new
    may do, so that a later change to that reaches everyone it should. */
export const permissionsField = {
  column: "permissions_json",
  store: (v) => (v == null ? null : JSON.stringify(cleanPermissions(v))),
  load: (v) => (v ? cleanPermissions(JSON.parse(v)) : FIRST_PERMISSIONS),
};
