import { addToComposer } from "@/features/chat/stores/composerAdditions";
import { workOn } from "../localWork";
import { closeSide } from "./side";
import { liesOver } from "./usePanelSize";

/* The only ways from the panel into the message box. Nothing is ever sent from here: the
   person reads what was put there, changes it and presses send themselves (LAWS/CHAT.md).

   In a narrow window the panel lies over the box. It is shut first, or the person would press
   and see nothing happen. */

const makeRoom = (changeId: string) => {
  if (liesOver()) closeSide(changeId, "hq");
};

/** Adds words or pictures to what the person is writing, and puts the cursor there. */
export function putInMessage(
  changeId: string,
  addition: { text?: string; files?: File[] },
) {
  const { sessionId } = workOn(changeId) ?? {};
  if (!sessionId) return;
  makeRoom(changeId);
  addToComposer(sessionId, addition);
}

/** Only puts the cursor there. Nothing happens while the conversation can only be read. */
export function goToMessage(changeId: string) {
  makeRoom(changeId);
  // Not before the panel is gone: what it covers does not take the keyboard.
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>("[data-chat-composer]")?.focus(),
  );
}
