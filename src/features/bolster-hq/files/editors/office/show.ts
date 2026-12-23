import type { OfficeKind } from "./conversation";
import type { Run } from "./run";
import type { Stage } from "./stage";

/* The slides on the whole screen, for who edits them and for who only looks. The editor
   shows them, in its frame. Here the frame gets the screen, because a browser only gives
   that to the page where somebody clicked. */

export function createShow({
  kind,
  stage,
  now,
}: {
  kind: OfficeKind;
  stage: Stage;
  /** The editor that has the file at this moment. */
  now: () => (Pick<Run, "frame"> & { element: HTMLIFrameElement }) | null;
}) {
  /** The frame that this gave the screen to. A show that began in the frame, with the
      editor's own button, has it already. */
  let enlarged: HTMLIFrameElement | null = null;

  const giveBack = () => {
    if (enlarged && document.fullscreenElement === enlarged)
      void document.exitFullscreen();
    enlarged = null;
    stage.fill(false);
  };
  const onScreenChange = () => {
    if (!enlarged || document.fullscreenElement) return;
    // Esc on a whole screen only tells the browser, and only this page hears of it.
    now()?.frame.tell("present", false);
    giveBack();
  };
  document.addEventListener("fullscreenchange", onScreenChange);

  return {
    canPresent: kind === "slides",
    /** Starts with the slide that is on screen. Has to be called in the click itself. */
    async present() {
      const run = now();
      if (!run || enlarged) return;
      enlarged = run.element;
      try {
        await run.element.requestFullscreen();
      } catch {
        // Not every browser or window has a whole screen to give. Then it is this window.
        stage.fill(true);
      }
      run.element.focus();
      run.frame.tell("present", true);
    },
    /** The frame says that a show is over, or the frame itself is. */
    over: giveBack,
    remove: () =>
      document.removeEventListener("fullscreenchange", onScreenChange),
  };
}
