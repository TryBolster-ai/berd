import { useLayoutEffect, useRef } from "react";
import { MessageText } from "../../../chat/MessageText";
import { FaIcon } from "../../../components/FaIcon";
import { FileIcon } from "../../FileIcon";
import { type FileChatMessage, type HqFile, titleOf } from "../../types";
import { useFile } from "../../useFiles";
import type { AgentChat } from "./agentChat";
import { Reply } from "./Reply";
import { WhoAnswers } from "./WhoAnswers";

const NEAR_PX = 60;

/** The questions and the answers, with the one that is being written at the end. */
export function Conversation({
  file,
  chat,
  onAgain,
}: {
  file: HqFile;
  chat: AgentChat;
  onAgain: () => void;
}) {
  const { messages, working, writing, doing } = chat;
  const end = useFollowEnd(chat);
  if (!messages) return <div className="flex-1" />;
  const asked = messages.findLast((m) => m.role === "user");
  return (
    <div
      ref={end}
      role="log"
      aria-label="Chat with the agent"
      aria-busy={working}
      className="flex-1 min-h-0 overflow-y-auto b-scroll px-4 py-3 space-y-4"
    >
      {messages.map((m, i) =>
        m.role === "user" ? (
          <Question key={m.id} message={m} />
        ) : (
          <Reply
            key={m.id}
            file={file}
            message={m}
            agentId={askedBefore(messages, i)?.agentId}
            // An older one was answered by asking something else.
            onAgain={
              i === messages.length - 1 && !working ? onAgain : undefined
            }
          />
        ),
      )}
      {working && (
        <div className="space-y-1.5">
          <WhoAnswers agentId={asked?.agentId} />
          {writing && <MessageText text={writing} />}
          <p className="b-agent-doing" role="status">
            <FaIcon name="refresh" spin className="w-3 h-3" />
            {doing ??
              (writing
                ? "Writing"
                : messages.at(-1)?.corrected
                  ? "Putting it right"
                  : "Thinking")}
          </p>
        </div>
      )}
    </div>
  );
}

/** The question that a message answers. An agent that puts something right says a second
    thing about the same one. */
const askedBefore = (messages: FileChatMessage[], at: number) =>
  messages.slice(0, at).findLast((m) => m.role === "user");

function Question({ message }: { message: FileChatMessage }) {
  const { text, selection, files } = message;
  return (
    <div className="flex flex-col items-end gap-1">
      {selection && (
        <p className="b-agent-quote max-w-[88%]">
          <FaIcon name="quote" className="w-2.5 h-2.5 mt-1" />
          <span className="line-clamp-2">{selection}</span>
        </p>
      )}
      <p className="b-agent-question">{text}</p>
      {files && (
        <span className="flex flex-wrap justify-end gap-1.5">
          {files.map((id) => (
            <AlongWith key={id} id={id} />
          ))}
        </span>
      )}
    </div>
  );
}

/** A file that was read along. Nothing for one they can no longer see. */
function AlongWith({ id }: { id: string }) {
  const file = useFile(id);
  return file ? (
    <span
      className="inline-flex items-center gap-1 text-xs"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FileIcon file={file} className="w-3 h-3" />
      {titleOf(file)}
    </span>
  ) : null;
}

/** Keeps the newest in view, unless they scrolled up to read. */
function useFollowEnd(chat: AgentChat) {
  const box = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !chat) return;
    // How far they were from the end before it grew.
    const above = height.current - el.scrollTop - el.clientHeight;
    if (above < NEAR_PX) el.scrollTop = el.scrollHeight;
    height.current = el.scrollHeight;
  }, [chat]);
  return box;
}
