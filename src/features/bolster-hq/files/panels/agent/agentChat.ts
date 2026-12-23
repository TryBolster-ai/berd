import { useEffect } from "react";
import { create } from "zustand";
import { onRealtime } from "../../../platform/realtime";
import { useOpenFile } from "../../screen/useOpenFile";
import { fileApi } from "../../api";
import type {
  AgentRequest,
  FileChatMessage,
  FileKind,
  HqFile,
} from "../../types";
import { latest } from "../latest";
import { rememberAsked } from "./askedHere";
import { ownKey, useOwnKey } from "./whose";

export interface AgentChat {
  /** Null until they have arrived. */
  messages: FileChatMessage[] | null;
  working: boolean;
  /** The reply as far as it is written. */
  writing: string;
  /** What the agent is doing besides, such as reading another file. */
  doing: string | null;
  problem: string | null;
}
const NOTHING: AgentChat = {
  messages: null,
  working: false,
  writing: "",
  doing: null,
  problem: null,
};

/* By person and file, see whose.ts. Outside the panel, so that an answer goes on while
   the panel is closed. */
export const useChats = create<Record<string, AgentChat>>(() => ({}));

const chatOf = (key: string) => useChats.getState()[key] ?? NOTHING;
const change = (key: string, part: Partial<AgentChat>) =>
  useChats.setState({ [key]: { ...chatOf(key), ...part } });

const loaders = new Map<string, () => Promise<void>>();
export function loadChat(fileId: string) {
  const key = ownKey(fileId);
  const load =
    loaders.get(key) ??
    latest(async () => {
      try {
        const { messages, working } = await fileApi.chat(fileId);
        change(key, {
          messages,
          working,
          problem: null,
          ...(!working && { writing: "", doing: null }),
        });
      } catch (err) {
        change(key, { problem: (err as Error).message });
      }
    });
  loaders.set(key, load);
  return load();
}

/** This person's chat with the agent about a file, live. */
export function useAgentChat(fileId: string): AgentChat {
  const key = useOwnKey(fileId);
  useEffect(() => {
    void loadChat(fileId);
    const stops = [
      onRealtime("connected", () => void loadChat(fileId)),
      onRealtime("file_chat", (data) => {
        if (data.fileId !== fileId) return;
        // Without either it says that a message was added or changed.
        if (data.writing === undefined && data.doing === undefined)
          void loadChat(fileId);
        else if (chatOf(key).working)
          change(key, {
            ...(data.writing !== undefined && {
              writing: String(data.writing),
            }),
            doing: data.doing ? String(data.doing) : null,
          });
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [fileId, key]);
  return useChats((s) => s[key]) ?? NOTHING;
}

/** HQ's server reads pages and text itself. Of anything else it only knows what was
    saved, so the editor says what is on the screen. */
const readsOnServer = (kind: FileKind) => kind === "page" || kind === "text";

/** The last request of each chat, to try it again just as it was. */
const lastAsked = new Map<string, AgentRequest>();
/** The question as it shows until HQ has it. */
const SENDING = "sending";

/** Asks the agent and shows the question right away. Throws words that can be shown
    when the question did not arrive. */
export async function askAgent(file: HqFile, request: AgentRequest) {
  const key = ownKey(file.id);
  const before = chatOf(key);
  const { again, selection, files, agentId } = request;
  change(key, {
    working: true,
    writing: "",
    doing: null,
    problem: null,
    messages: [
      ...(again
        ? withoutLastTry(before.messages ?? [])
        : (before.messages ?? [])),
      {
        id: SENDING,
        role: "user",
        text: request.message,
        at: new Date().toISOString(),
        canUndo: false,
        ...(agentId && { agentId }),
        ...(selection && { selection }),
        ...(files?.length && { files }),
      },
    ],
  });
  try {
    const { editor } = useOpenFile.getState();
    // What was typed a moment ago is part of the question.
    await editor.flush?.();
    const content = readsOnServer(file.kind)
      ? undefined
      : await editor.read?.();
    lastAsked.set(key, request);
    rememberAsked(file.id);
    await fileApi.ask(file.id, { ...request, ...(content && { content }) });
  } catch (err) {
    // Unless the chat arrived again since, which says more than what was here before.
    if (chatOf(key).messages?.at(-1)?.id === SENDING) change(key, before);
    // It may be refused because another tab is asking something.
    void loadChat(file.id);
    throw err;
  }
}

/** The same as on the server, see chatStore.mjs. */
function withoutLastTry(messages: FileChatMessage[]) {
  const last = messages.at(-1);
  if (!last?.failed && !last?.stopped) return messages;
  return messages.slice(0, messages.at(-2)?.role === "user" ? -2 : -1);
}

/** The request that failed or was stopped, to ask it again. */
export function lastRequest(
  fileId: string,
  messages: FileChatMessage[],
): AgentRequest | null {
  const asked = messages.findLast((m) => m.role === "user");
  if (!asked) return null;
  const known = lastAsked.get(ownKey(fileId));
  const { text, selection, files, agentId } = asked;
  // After HQ was reloaded only what the message says is left.
  const request =
    known?.message === text
      ? known
      : { message: text, selection, files, agentId };
  return { ...request, again: true };
}

export async function stopAgent(fileId: string) {
  await fileApi.stopAgent(fileId);
  await loadChat(fileId);
}
export async function undoAgent(fileId: string, messageId: string) {
  // What someone is typing right now stays, so it has to be there first.
  await useOpenFile.getState().editor.flush?.();
  await fileApi.undoAgent(fileId, messageId);
  await loadChat(fileId);
}
export async function clearChat(fileId: string) {
  await fileApi.clearChat(fileId);
  change(ownKey(fileId), { ...NOTHING, messages: [] });
}
