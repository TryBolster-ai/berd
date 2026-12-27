import {
  canUserAccessChannel,
  getAuthorizedBrainRepoIdsForUser,
} from "../auth/auth.mjs";
import { COLLECTIONS } from "./collections.mjs";

/* Who is told about a change: those who can see the item, before or after it. */
export function whoLostOrGained({ change, before, after }, snapshot) {
  const { collection, op } = change;
  const everyone = () => true;
  const nobody = () => false;

  if (COLLECTIONS[collection]?.members) {
    const could = (uid) => Boolean(before) && canUserAccessChannel(before, uid);
    const can = (uid) => Boolean(after) && canUserAccessChannel(after, uid);
    // A new or deleted item is all there is to know. Access to one that stays
    // also opens or closes its messages, tasks and pages.
    if (op === "create") return { sees: can, moved: nobody };
    if (op === "delete") return { sees: could, moved: nobody };
    return {
      sees: (uid) => could(uid) && can(uid),
      moved: (uid) => could(uid) !== can(uid),
    };
  }

  const placeOf = (item) =>
    collection === "sidebarItems"
      ? (uid) =>
          !item.private ||
          !item.ownerId ||
          item.ownerId === uid ||
          (item.memberIds ?? []).includes(uid)
      : collection === "tasks"
        ? (uid) =>
            !item.channelId ||
            canUserAccessChannel(
              snapshot?.channels.find((c) => c.id === item.channelId),
              uid,
            )
        : collection === "brainDocs"
          ? (uid) =>
              getAuthorizedBrainRepoIdsForUser(snapshot, uid).includes(
                item.repoId,
              )
          : everyone;
  const can = after ? placeOf(after) : everyone;
  const could = before ? placeOf(before) : can;
  return {
    sees: (uid) => could(uid) && can(uid),
    moved: (uid) => could(uid) !== can(uid),
  };
}
