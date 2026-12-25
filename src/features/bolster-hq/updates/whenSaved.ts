import { sendChanges } from "../store/useBolsterHqStore";

const LOOK_MS = 250;

const wait = (ms: number) => new Promise((next) => setTimeout(next, ms));

/* What is not saved yet already stops this tab from closing, and most of it is saved
   because of that question. Restarting the app does not ask, so it is asked here. What is
   written in a message box is no part of this, see keepDrafts.ts. */
const isSaved = () =>
  window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

/** Waits until nothing would be lost by closing HQ.
    @returns false when that takes too long, for example without a connection */
export async function whenSaved(withinMs = 10_000) {
  // Changes to the workspace stop nothing from closing, because they are kept on this
  // device. But only a moment after they were made, so they go out first.
  await Promise.race([sendChanges(), wait(withinMs)]);
  for (let waited = 0; !isSaved(); waited += LOOK_MS) {
    if (waited >= withinMs) return false;
    await wait(LOOK_MS);
  }
  return true;
}
