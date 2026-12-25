import { type FocusEvent, useLayoutEffect, useRef } from "react";

function nothingHasFocus(): boolean {
  const { activeElement } = document;
  return !activeElement || activeElement === document.body;
}

/**
 * Where the keyboard is while a question of an agent is on screen.
 *
 * Whoever is typing stays where they are, even when the question comes in the
 * middle of a word: the next Enter belongs to their text and must not allow a
 * command. Only when nothing has focus does the question itself take it, and
 * never one of its buttons, so that yes always takes a step of its own.
 *
 * After the last answer, focus goes back to where it came from, which mostly
 * is the text field.
 */
export function useQuestionFocus(questionId: string | null) {
  const ref = useRef<HTMLElement | null>(null);
  const cameFromRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!nothingHasFocus()) return;
    if (questionId) {
      ref.current?.focus({ preventScroll: true });
      return;
    }
    if (cameFromRef.current?.isConnected) {
      cameFromRef.current.focus({ preventScroll: true });
    }
    cameFromRef.current = null;
  }, [questionId]);

  const onFocus = ({ currentTarget, relatedTarget }: FocusEvent) => {
    if (
      relatedTarget instanceof HTMLElement &&
      !currentTarget.contains(relatedTarget)
    ) {
      cameFromRef.current = relatedTarget;
    }
  };

  return { ref, onFocus };
}
