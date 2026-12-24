import { requestHqServer } from "../platform/bridge";
import type { ChatMessage, ThreadReply } from "../types";
import type { Asked } from "./whoAnswers";

/** A message for an agent to answer, where it stands. */
export interface Question extends Asked {
  threadKey: string;
  messageId: string;
  /** The question is this reply in the thread of `messageId`. */
  replyId?: string;
  /** The answer goes in the thread of `messageId`. */
  inThread: boolean;
}

/** What the server posted as the answer. */
export type Posted =
  | { message: ChatMessage }
  | { msgId: string; reply: ThreadReply };

type Line =
  | { text: string }
  | { again: true }
  | { waiting: true }
  | ({ done: true; answered: boolean } & Partial<Posted>)
  | { error: string; needsAi: boolean };

export class NoAnswer extends Error {
  constructor(
    message: string,
    /** There is no AI account, so trying again does not help. */
    readonly needsAi = false,
  ) {
    super(message);
  }
}

/**
 * Has an agent answer. The server reads the conversation, asks the model and posts the
 * answer for everyone, also when this page is closed meanwhile. Here it is only watched.
 *
 * Resolves to what was posted, or null when the agent stayed quiet.
 *
 * @param onText gets all of the answer so far, each time there is more
 */
export async function askAgent(
  { agentId, ...where }: Question,
  onText: (text: string) => void,
  url?: string,
): Promise<Posted | null> {
  const res = await requestHqServer(
    `/api/v1/agents/${encodeURIComponent(agentId)}/answer`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...where,
        // The server is somewhere else, and people ask what day it is.
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    },
    url,
  );
  if (!res.ok || !res.body) {
    const { error } = await res.json().catch(() => ({ error: null }));
    throw new NoAnswer(error || "The HQ server could not do that");
  }
  let text = "";
  for await (const line of linesOf(res.body)) {
    if ("error" in line) throw new NoAnswer(line.error, line.needsAi);
    if ("done" in line) return line.answered ? (line as Posted) : null;
    if ("again" in line) text = "";
    else if ("text" in line) text += line.text;
    else continue;
    onText(text);
  }
  throw new NoAnswer(
    "The connection to HQ broke. The answer may still come, so wait a moment before you try again.",
  );
}

async function* linesOf(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const lines = (rest + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      rest = lines.pop() ?? "";
      for (const line of lines) if (line) yield JSON.parse(line) as Line;
    }
  } catch {
    // It broke off, which whoever reads finds out by the end that is missing.
  }
}
