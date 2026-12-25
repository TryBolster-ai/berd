import { create } from "zustand";

/** What is waiting to be put into a message box. */
export interface ComposerAddition {
  text?: string;
  files?: File[];
}

/**
 * What other parts of the app want in a conversation's message box, such as a marked picture of
 * the running app. The box could only be filled when it was made: a draft was given to it once
 * and it did not look again.
 *
 * Nothing here sends. The person sees the words and pictures in the box, can change them and
 * presses send themselves, so the queue and its laws (LAWS/CHAT.md) are not touched.
 *
 * Kept until a box takes it, because the box may not be there yet: the conversation is still
 * being opened, or a waiting message is being edited in it. Not kept over a restart: files
 * cannot be, and words about a picture that is gone would only puzzle.
 */
interface ComposerAdditionsStore {
  bySession: Record<string, readonly ComposerAddition[]>;
}

const useComposerAdditionsStore = create<ComposerAdditionsStore>()(() => ({
  bySession: {},
}));

/** Adds to what the person is writing. Never sends. Waits when the box is not there yet. */
export function addToComposer(
  sessionId: string,
  addition: ComposerAddition,
): void {
  if (!addition.text?.trim() && !addition.files?.length) return;
  useComposerAdditionsStore.setState(({ bySession }) => ({
    bySession: {
      ...bySession,
      [sessionId]: [...(bySession[sessionId] ?? []), addition],
    },
  }));
}

/** Whether something waits for this conversation's box. */
export function useHasComposerAdditions(sessionId: string | undefined) {
  return useComposerAdditionsStore((s) =>
    sessionId ? Boolean(s.bySession[sessionId]) : false,
  );
}

/** Hands everything over, in the order it came. Each thing is given out only once, so that two
    boxes of one conversation cannot both add it. */
export function takeComposerAdditions(
  sessionId: string,
): readonly ComposerAddition[] {
  const { [sessionId]: waiting = [], ...rest } =
    useComposerAdditionsStore.getState().bySession;
  if (waiting.length > 0)
    useComposerAdditionsStore.setState({ bySession: rest });
  return waiting;
}
