import { type Ref, useCallback, useEffect, useRef } from "react";
import { VoiceMicButton } from "../components/VoiceMicButton";
import type { VoiceTarget } from "../hooks/useVoiceTranscription";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Composer, type ComposerHandle } from "./Composer";
import { readDraft, writeDraft, writeDraftBody } from "./drafts";
import { ToolButton } from "./FormatBar";
import { splitFiles } from "./files";
import { plainText } from "./plainText";

const TYPING_PAUSE_MS = 2500;

/** Tells the others while someone types, and stops when they pause or leave. */
function useTypingSignal(threadKey: string) {
  const setTyping = useBolsterHqStore((s) => s.setTypingInThread);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    setTyping(threadKey, false);
  }, [setTyping, threadKey]);
  useEffect(() => stop, [stop]);
  const signal = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    else setTyping(threadKey, true);
    timer.current = setTimeout(stop, TYPING_PAUSE_MS);
  }, [setTyping, stop, threadKey]);
  return { signal, stop };
}

/** Writes to a channel or direct message. Its draft survives going elsewhere, but
    not closing the page. */
export function ConversationComposer({
  threadKey,
  channelId,
  target,
  activeVoiceTarget,
  onToggleVoice,
  onEditLast,
  ref,
}: {
  threadKey: string;
  /** Null in a direct message. */
  channelId: string | null;
  target: string;
  activeVoiceTarget: VoiceTarget | null;
  onToggleVoice: (target: VoiceTarget) => void;
  onEditLast: () => boolean;
  ref?: Ref<ComposerHandle>;
}) {
  const { signal, stop } = useTypingSignal(threadKey);
  const listening = activeVoiceTarget === "chat";

  return (
    <Composer
      ref={ref}
      threadKey={threadKey}
      draftKey={threadKey}
      autoFocus
      onType={(text) => (text.trim() ? signal() : stop())}
      onSubmit={(text) => {
        stop();
        if (listening) onToggleVoice("chat");
        writeDraft(threadKey, "");
        void useBolsterHqStore.getState().sendText(threadKey, text);
      }}
      onArrowUp={onEditLast}
      placeholder={
        listening ? "Listening… speak to transcribe" : `Message ${target}`
      }
      listening={listening}
      tools={
        <ToolButton
          icon="checkSquare"
          label="Create task from draft"
          onClick={() => {
            const title = plainText(splitFiles(readDraft(threadKey)).body);
            if (!title) return;
            const { addChannelTask, currentUserId } =
              useBolsterHqStore.getState();
            addChannelTask(channelId, title, currentUserId, "Today");
            // A task holds no files, so they stay for the next message.
            writeDraftBody(threadKey, "");
          }}
        />
      }
      voice={
        <VoiceMicButton
          target="chat"
          activeTarget={activeVoiceTarget}
          onToggle={onToggleVoice}
        />
      }
    />
  );
}
