import { toast } from "sonner";
import { create } from "zustand";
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
}

/* What someone was writing, by the box they were writing it in. Kept outside the
   boxes, so that closing the panel, going to another file or losing the connection
   never costs anyone their words. It lasts until HQ is closed or loaded again. */
const useDrafts = create<Record<string, Draft>>(() => ({}));

export const useDraft = (key: string): Draft | undefined =>
  useDrafts((s) => s[key]);

/** Where an answer to a thread is kept. */
export const answerKey = (fileId: string, threadId: string) =>
  `${fileId}/${threadId}`;

/** The threads of a file with an answer that was begun and not sent. */
export function useBegunAnswers(fileId: string): (threadId: string) => boolean {
  const drafts = useDrafts();
  return (threadId) => Boolean(drafts[answerKey(fileId, threadId)]?.text);
}

export const keepDraft = (key: string, draft: Draft) =>
  useDrafts.setState({ [key]: draft });

export const dropDraft = (key: string) =>
  useDrafts.setState(({ [key]: _draft, ...rest }) => rest, true);

/** Puts words that did not arrive back in their box, in front of anything written
    there since. */
export function giveBack(file: HqFile, key: string, draft: Draft) {
  const since = useDrafts.getState()[key]?.text;
  const text = since ? `${draft.text}\n\n${since}` : draft.text;
  keepDraft(key, { ...draft, text });
  const { fileId, panel } = useOpenFile.getState();
  if (fileId === file.id && panel === "comments") return;
  // They went on to something else and do not see the box.
  toast.error(`Your comment on ${titleOf(file)} was not sent`, {
    description: "It is kept there, to send again.",
    action: { label: "Open", onClick: () => openComments(file.id) },
  });
}
