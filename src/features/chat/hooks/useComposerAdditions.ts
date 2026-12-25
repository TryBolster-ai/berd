import { type RefObject, useEffect } from "react";
import {
  takeComposerAdditions,
  useHasComposerAdditions,
} from "../stores/composerAdditions";

/** Below what is written already, with an empty line between, so that nobody's own sentence
    runs into words that were added for them. */
function below(written: string, added: string): string {
  return written.trim() ? `${written.trimEnd()}\n\n${added}` : added;
}

/**
 * Puts what other parts of the app want to say (`addToComposer`) into the message box, as if
 * the person had typed and pasted it: words below theirs, files as pasted pictures, the cursor
 * at the end. It is part of the draft from then on, and only the person sends it.
 *
 * Waits while a message from the queue is being edited in the box. That one keeps its own words
 * and pictures (LAWS/CHAT.md), and somebody who is correcting it did not ask for more in it.
 */
export function useComposerAdditions(box: {
  /** Undefined while the box cannot be written in. What comes then waits, too. */
  sessionId: string | undefined;
  isEditingQueued: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** What is in the box now, also when it is newer than what is on screen. */
  textRef: RefObject<string>;
  setTextWithCursorAtEnd: (text: string) => void;
  /** Left out where the box takes no pictures. Then only the words are added. */
  addFiles?: (files: File[]) => Promise<void>;
}) {
  const {
    sessionId,
    isEditingQueued,
    textareaRef,
    textRef,
    setTextWithCursorAtEnd,
    addFiles,
  } = box;
  const hasAdditions = useHasComposerAdditions(sessionId);

  useEffect(() => {
    if (!sessionId || !hasAdditions || isEditingQueued) return;
    const additions = takeComposerAdditions(sessionId);
    const words = additions.flatMap(({ text }) => text?.trim() || []);
    const files = additions.flatMap((addition) => addition.files ?? []);
    if (words.length > 0)
      setTextWithCursorAtEnd(words.reduce(below, textRef.current));
    if (files.length > 0) void addFiles?.(files);
    textareaRef.current?.focus();
  }, [
    sessionId,
    hasAdditions,
    isEditingQueued,
    textareaRef,
    textRef,
    setTextWithCursorAtEnd,
    addFiles,
  ]);
}
