import { useEffect } from "react";
import { type EditorHandle, useOpenFile } from "../../screen/useOpenFile";
import { fileApi } from "../../api";
import type { FileChatMessage, HqFile } from "../../types";
import { useAgentChat } from "./agentChat";
import { wasAskedHere } from "./askedHere";

/* Some files only their open editor can change. The agent's answer then has a list of
   steps, and this carries them out: once, and in the window where they were asked for.
   Another window of the same person shows the same answer and leaves the file alone. */

const begunKey = (messageId: string) => `hq-agent-begun:${messageId}`;

export const waitsForSteps = (m: FileChatMessage) =>
  Boolean(m.operations?.length) && m.applied === undefined;

type Outcome = { result: string; failed?: boolean };

const carryOut = async (
  apply: NonNullable<EditorHandle["apply"]>,
  message: FileChatMessage,
): Promise<Outcome> => {
  const key = begunKey(message.id);
  // Doing it twice would be worse than not at all: some of it may be in the file.
  if (localStorage.getItem(key))
    return {
      result: "HQ was closed before this was finished. Check the file",
      failed: true,
    };
  localStorage.setItem(key, new Date().toISOString());
  try {
    return { result: await apply(message.operations ?? []) };
  } catch (err) {
    return { result: (err as Error).message, failed: true };
  }
};

const running = new Set<string>();

/** Carries out what the agent decided, unless that was done or is being done. */
export async function runSteps(
  fileId: string,
  message: FileChatMessage,
  apply: NonNullable<EditorHandle["apply"]>,
) {
  if (running.has(message.id)) return;
  running.add(message.id);
  const work = async () => {
    const outcome = await carryOut(apply, message);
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
  const apply = useOpenFile((s) =>
    s.fileId === file.id && !s.version ? s.editor.apply : undefined,
  );
  const last = messages?.at(-1);
  useEffect(() => {
    if (!apply || !last || !waitsForSteps(last) || !wasAskedHere(file.id))
      return;
    // HQ could not be reached to say how it went, so the message goes on waiting.
    runSteps(file.id, last, apply).catch(() => {});
  }, [file.id, last, apply]);
}
