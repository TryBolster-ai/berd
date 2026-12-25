import { create } from "zustand";
import type { FileChatMessage } from "../../types";
import { ownKey, useOwnKey } from "./whose";

/** A question that was not sent yet. */
export interface Draft {
  text: string;
  /** Other files to read along, as ids. */
  files: string[];
}
const EMPTY: Draft = { text: "", files: [] };

interface Drafts {
  /** What one was typing for each file, by person and file. Kept until HQ is closed,
      and over the restart of an update. */
  written: Record<string, Draft>;
  /** The agent they chose last, or null for the one for files. */
  agentId: string | null;
  /** Whether changes come as suggestions, in files that have them. Stays as they left
      it. */
  suggest: boolean;
}

export const useDrafts = create<Drafts>(() => ({
  written: {},
  agentId: null,
  suggest: false,
}));

export const useDraft = (fileId: string) => {
  const key = useOwnKey(fileId);
  return useDrafts((s) => s.written[key]) ?? EMPTY;
};

export const draftOf = (fileId: string) =>
  useDrafts.getState().written[ownKey(fileId)] ?? EMPTY;

export const setDraft = (fileId: string, part: Partial<Draft>) =>
  useDrafts.setState((s) => ({
    written: {
      ...s.written,
      [ownKey(fileId)]: { ...draftOf(fileId), ...part },
    },
  }));

/** Up to five, which is what the server reads. */
export const MAX_FILES = 5;

/** The questions asked before, newest first, to get one back with the arrow up. */
export const askedBefore = (messages: FileChatMessage[] | null) => [
  ...new Set(
    (messages ?? [])
      .filter((m) => m.role === "user")
      .map((m) => m.text)
      .reverse(),
  ),
];
