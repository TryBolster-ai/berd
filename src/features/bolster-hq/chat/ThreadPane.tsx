import { useEffect, useRef } from "react";
import { AnswerRows } from "../agents/AnswerRows";
import { FaIcon } from "../components/FaIcon";
import { ResizeHandle } from "../components/ResizeHandle";
import { VoiceMicButton } from "../components/VoiceMicButton";
import type { VoiceTarget } from "../hooks/useVoiceTranscription";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { ChatMessage, ThreadReply } from "../types";
import { Composer } from "./Composer";
import { DeliveryPill } from "./DeliveryPill";
import { addFiles, threadDraftKey, writeDraft } from "./drafts";
import { FileDrop } from "./FileDrop";
import { MessageText } from "./MessageText";
import { stickToBottom } from "./stickToBottom";

/** A message and its replies, beside the conversation. */
export function ThreadPane({
  threadKey,
  message,
  title,
  activeVoiceTarget,
  onToggleVoice,
}: {
  threadKey: string;
  message: ChatMessage;
  title: string;
  activeVoiceTarget: VoiceTarget | null;
  onToggleVoice: (target: VoiceTarget) => void;
}) {
  const threadWidth = useBolsterHqStore((s) => s.threadWidth);
  const setThreadWidth = useBolsterHqStore((s) => s.setThreadWidth);
  const close = useBolsterHqStore((s) => s.closeMessageThread);
  const draftKey = threadDraftKey(message.id);
  const end = useRef<HTMLDivElement>(null);
  const listening = activeVoiceTarget === "thread";

  const count = message.replies.length;
  useEffect(() => {
    void count;
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [count]);

  return (
    <>
      <ResizeHandle
        className="hidden sm:block"
        direction="right"
        getStartWidth={() => threadWidth}
        onResize={setThreadWidth}
        onReset={() => setThreadWidth(340)}
        label="Width of the thread"
        title="Drag to resize thread (double-click to reset)"
      />
      <div
        className="fixed inset-0 sm:static z-50 sm:z-auto shrink-0 flex flex-col min-h-0"
        style={{
          width:
            typeof window !== "undefined" && window.innerWidth >= 640
              ? `${threadWidth}px`
              : "100%",
          background: "var(--b-white)",
          borderLeft: "1px solid var(--b-pitch-200)",
        }}
      >
        <div
          className="px-4 py-3 flex items-center justify-between shrink-0"
          style={{ borderBottom: "1px solid var(--b-pitch-200)" }}
        >
          <div>
            <div className="b-h text-sm leading-tight">Thread</div>
            <div className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              {title}
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="b-btn b-btn-ghost px-2 py-1"
          >
            <FaIcon name="x" className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>

        <FileDrop
          className="flex-1 flex flex-col min-h-0"
          onFiles={(files) => addFiles(draftKey, threadKey, files)}
        >
          <div
            ref={stickToBottom}
            className="flex-1 overflow-y-auto b-scroll p-4 space-y-3"
          >
            <div
              className="pb-3"
              style={{ borderBottom: "1px solid var(--b-pitch-200)" }}
            >
              <Entry entry={message} />
            </div>
            {message.replies.map((reply) => (
              <Entry key={reply.id} entry={reply} />
            ))}
            <AnswerRows threadKey={threadKey} threadOf={message.id} />
            <div ref={end} />
          </div>
          <div className="px-3 pt-1 shrink-0">
            <Composer
              key={message.id}
              threadKey={threadKey}
              draftKey={draftKey}
              autoFocus
              onSubmit={(text) => {
                if (listening) onToggleVoice("thread");
                writeDraft(draftKey, "");
                void useBolsterHqStore
                  .getState()
                  .sendThreadReply(threadKey, message.id, text);
              }}
              placeholder={
                listening ? "Listening… speak to transcribe" : "Reply in thread"
              }
              listening={listening}
              voice={
                <VoiceMicButton
                  target="thread"
                  activeTarget={activeVoiceTarget}
                  onToggle={onToggleVoice}
                  compact
                />
              }
            />
          </div>
        </FileDrop>
      </div>
    </>
  );
}

function Entry({ entry }: { entry: ChatMessage | ThreadReply }) {
  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-1.5">
        <span
          className="text-xs font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          {entry.author}
        </span>
        <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          {entry.time}
        </span>
        <DeliveryPill status={entry.deliveryStatus} />
      </div>
      <MessageText text={entry.text} />
    </div>
  );
}
