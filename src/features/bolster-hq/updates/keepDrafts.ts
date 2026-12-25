import { isTauriRuntime } from "../platform/bridge";
import {
  type Draft as Question,
  useDrafts as useQuestions,
} from "../files/panels/agent/drafts";
import { type Draft, useDrafts } from "../products/drafts";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* What someone wrote and has not sent, over the restart of an update. HQ loses it when it
   is closed, and people know that. They do not think of it when they click "Update
   available", which often is in the middle of a message.

   A sent message that was being changed is not open for that again after the restart, but
   their words are there once they click Edit. */

const KEY = "bolster-hq:drafts-over-update";

/** Only this tab's. The app starts anew, which empties that, and has no tabs. */
export const overRestart = () =>
  isTauriRuntime() ? window.localStorage : window.sessionStorage;

interface Kept {
  personId: string;
  chat: Record<string, string>;
  canvas: string;
  products: Record<string, Draft>;
  /** To agents, about files. */
  questions: Record<string, Question>;
}

export function keepDrafts() {
  const s = useBolsterHqStore.getState();
  const kept: Kept = {
    personId: s.currentUserId,
    chat: s.chatDrafts,
    canvas: s.canvasComposerDraft,
    products: useDrafts.getState(),
    questions: useQuestions.getState().written,
  };
  try {
    overRestart().setItem(KEY, JSON.stringify(kept));
  } catch {
    // No room, or not allowed. The update is still what they asked for.
  }
}

/** Once, and only for the person who wrote them. On the sign-in screen nobody knows yet who
    that will be, so they wait until someone is signed in. */
export function bringDraftsBack() {
  if (useBolsterHqStore.getState().needsCompanySetup) {
    const stop = useBolsterHqStore.subscribe((s) => {
      if (s.needsCompanySetup) return;
      stop();
      bringDraftsBack();
    });
    return;
  }
  try {
    const text = overRestart().getItem(KEY);
    if (!text) return;
    overRestart().removeItem(KEY);
    const { personId, chat, canvas, products, questions }: Kept =
      JSON.parse(text);
    if (personId !== useBolsterHqStore.getState().currentUserId) return;
    useBolsterHqStore.setState((s) => ({
      chatDrafts: { ...chat, ...s.chatDrafts },
      canvasComposerDraft: s.canvasComposerDraft || canvas,
    }));
    useDrafts.setState((s) => ({ ...products, ...s }));
    useQuestions.setState((s) => ({ written: { ...questions, ...s.written } }));
  } catch (err) {
    console.warn("[updates]", err);
  }
}
