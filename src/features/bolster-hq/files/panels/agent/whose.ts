import { useBolsterHqStore } from "../../../store/useBolsterHqStore";

/* Chats and what is being written in them are someone's own. Another person can sign in
   on this screen without HQ being loaded again, so they are kept by person and file. */

const keyOf = (personId: string, fileId: string) => `${personId} ${fileId}`;

export const ownKey = (fileId: string) =>
  keyOf(useBolsterHqStore.getState().currentUserId, fileId);

export const useOwnKey = (fileId: string) =>
  keyOf(
    useBolsterHqStore((s) => s.currentUserId),
    fileId,
  );
