import { useEffect } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { onDevice } from "../../onDevice";
import { type FileSelection, useOpenFile } from "../../screen/useOpenFile";
import { type HqFile, titleOf } from "../../types";
import { openComments } from "./openComments";

/** Words that were not sent yet. */
export interface Draft {
  text: string;
  /** The text in the file they are about, for a new comment. */
  on: FileSelection | null;
  /** Why they did not arrive, when they were sent. */
  problem: string | null;
  /**
   * Under which these very words were sent. The server may have them, only its answer was
   * lost, and with the same key they are there once. They used to be there twice. Words
   * that someone changed are another comment.
   */
  sentAs?: string;
}

/* What someone was writing, by the box they were writing it in. Kept outside the
   boxes, so that closing the panel, going to another file or losing the connection
   never costs anyone their words. They are on this device as well, because closing HQ
   used to. */
const useDrafts = create<Record<string, Draft>>(() => ({}));
const onThisDevice = onDevice("comment");

/** Brings back what was written before HQ was closed, in the boxes with these keys. */
function bringBack(isWanted: (key: string) => boolean) {
  const now = useDrafts.getState();
  for (const key of onThisDevice.list())
    if (isWanted(key) && !now[key])
      try {
        useDrafts.setState({ [key]: JSON.parse(onThisDevice.get(key) ?? "") });
      } catch {
        onThisDevice.remove(key);
      }
}

export function useDraft(key: string): Draft | undefined {
  useEffect(() => bringBack((k) => k === key), [key]);
  return useDrafts((s) => s[key]);
}

/** Where an answer to a thread is kept. */
export const answerKey = (fileId: string, threadId: string) =>
  `${fileId}/${threadId}`;

/** The threads of a file with an answer that was begun and not sent. */
export function useBegunAnswers(fileId: string): (threadId: string) => boolean {
  useEffect(() => bringBack((k) => k.startsWith(`${fileId}/`)), [fileId]);
  const drafts = useDrafts();
  return (threadId) => Boolean(drafts[answerKey(fileId, threadId)]?.text);
}

export const keepDraft = (key: string, draft: Draft) => {
  useDrafts.setState({ [key]: draft });
  onThisDevice.set(key, JSON.stringify(draft));
};

const emptyBox = (key: string) =>
  useDrafts.setState(({ [key]: _draft, ...rest }) => rest, true);

export const dropDraft = (key: string) => {
  emptyBox(key);
  onThisDevice.remove(key);
};

/** Takes the words out of their box and sends them. This device has them until they
    have arrived. */
export async function sendDraft(
  file: HqFile,
  key: string,
  draft: Omit<Draft, "problem">,
  send: (text: string, sentAs: string) => Promise<unknown>,
) {
  const sentAs = draft.sentAs ?? crypto.randomUUID();
  keepDraft(key, { ...draft, sentAs, problem: null });
  emptyBox(key);
  try {
    await send(draft.text, sentAs);
    // Unless they began another one meanwhile.
    if (!useDrafts.getState()[key]) onThisDevice.remove(key);
  } catch (err) {
    giveBack(file, key, { ...draft, sentAs, problem: (err as Error).message });
  }
}

/** Puts words that did not arrive back in their box, in front of anything written
    there since. */
export function giveBack(file: HqFile, key: string, draft: Draft) {
  const since = useDrafts.getState()[key]?.text;
  keepDraft(
    key,
    since
      ? { ...draft, text: `${draft.text}\n\n${since}`, sentAs: undefined }
      : draft,
  );
  const { fileId, panel } = useOpenFile.getState();
  if (fileId === file.id && panel === "comments") return;
  // They went on to something else and do not see the box.
  toast.error(`Your comment on ${titleOf(file)} was not sent`, {
    description: "It is kept there, to send again.",
    action: { label: "Open", onClick: () => openComments(file.id) },
  });
}
