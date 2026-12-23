import { useEffect } from "react";
import { cameOutWrong } from "../../../../../../server/files/agent/shared/outcome.mjs";
import { type EditorHandle, useOpenFile } from "../../screen/useOpenFile";
import { fileApi } from "../../api";
import type { FileChatMessage, HqFile, StepsOutcome } from "../../types";
import { useAgentChat } from "./agentChat";
import { rememberAsked, wasAskedHere } from "./askedHere";

/* Some files only their open editor can change. The agent's answer then has a list of
   steps, and this carries them out: once, and in the window where they were asked for.
   Another window of the same person shows the same answer and leaves the file alone.

   When something came out wrong, what the file says now goes along, and HQ asks the agent
   once more: see server/files/agent/correcting.mjs. Its new steps are carried out here as
   well, like any others. */

const begunKey = (messageId: string) => `hq-agent-begun:${messageId}`;

export const waitsForSteps = (m: FileChatMessage) =>
  Boolean(m.operations?.length) && m.applied === undefined;

/** What an open editor has to be able to do for this. */
export interface StepsEditor {
  apply: NonNullable<EditorHandle["apply"]>;
  read?: EditorHandle["read"];
}

/** With the file as it is now, when the agent has to see it again. One that cannot be
    read any more, as it was closed, is not worth another problem. */
const withContent = async (
  outcome: StepsOutcome,
  { read }: StepsEditor,
): Promise<StepsOutcome> => {
  if (!cameOutWrong(outcome)) return outcome;
  const content = await read?.().catch(() => undefined);
  return content === undefined ? outcome : { ...outcome, content };
};

const carryOut = async (
  editor: StepsEditor,
  message: FileChatMessage,
): Promise<StepsOutcome> => {
  const key = begunKey(message.id);
  // Doing it twice would be worse than not at all: some of it may be in the file. For the
  // same reason the agent does not try again.
  if (localStorage.getItem(key))
    return {
      result: "HQ was closed before this was finished. Check the file",
      failed: true,
    };
  localStorage.setItem(key, new Date().toISOString());
  try {
    const result = await editor.apply(message.operations ?? []);
    return await withContent({ result }, editor);
  } catch (err) {
    const result = (err as Error).message;
    return withContent({ result, failed: true }, editor);
  }
};

const running = new Set<string>();

/** Carries out what the agent decided, unless that was done or is being done. */
export async function runSteps(
  fileId: string,
  message: FileChatMessage,
  editor: StepsEditor,
) {
  if (running.has(message.id)) return;
  running.add(message.id);
  const work = async () => {
    const outcome = await carryOut(editor, message);
    // The next steps are for this window too, wherever the first ones were asked for.
    rememberAsked(fileId);
    await fileApi.carriedOut(fileId, message.id, outcome);
    localStorage.removeItem(begunKey(message.id));
  };
  try {
    // Two windows cannot both hold it. The one that comes second leaves it.
    if (navigator.locks)
      await navigator.locks.request(
        begunKey(message.id),
        { ifAvailable: true },
        async (lock) => {
          if (lock) await work();
        },
      );
    else await work();
  } finally {
    running.delete(message.id);
  }
}

/** Carries out the steps this window asked for, as soon as the editor can. */
export function useSteps(file: HqFile) {
  const { messages } = useAgentChat(file.id);
  const editor = useStepsEditor(file.id);
  const last = messages?.at(-1);
  useEffect(() => {
    if (!editor || !last || !waitsForSteps(last) || !wasAskedHere(file.id))
      return;
    // HQ could not be reached to say how it went, so the message goes on waiting.
    runSteps(file.id, last, editor).catch(() => {});
  }, [file.id, last, editor]);
}

/** The editor with this file open, when it can carry out steps. Not while an earlier
    version is on screen. */
export function useStepsEditor(fileId: string): StepsEditor | null {
  const editor = useOpenFile((s) =>
    s.fileId === fileId && !s.version ? s.editor : null,
  );
  return editor?.apply ? (editor as StepsEditor) : null;
}
