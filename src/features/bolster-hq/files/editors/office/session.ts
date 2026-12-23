import { toast } from "sonner";
import { createStore } from "zustand";
import { fileApi } from "../../api";
import { tabId } from "../../screen/presence";
import { type FileVersion, type HqFile, titleOf } from "../../types";
import { showNothingToSave } from "../saveState";
import type {
  OfficeKind,
  OfficeProblem,
  OfficeStep,
  Place,
} from "./conversation";
import { createEnding } from "./ending";
import { tooLarge } from "./limits";
import { ListOver } from "./list";
import { officeAddress, officeApi } from "./officeApi";
import { followPhone, isPhone } from "./phone";
import { createRun, type Run, type WhyOver } from "./run";
import { createShow } from "./show";
import { placeIn } from "./spots";
import { createStage } from "./stage";
import { withPictures } from "./stepPictures";
import { createPatience, isUnreached, reaching, unreached } from "./unreached";

/* One office file that is open in this tab, from the first moment to the last. It
   does not belong to a screen, because it has to outlive it, see openFiles.ts. */

export interface OfficeView {
  /** `missing`: the server has no editors. `refused`: trying again will not help.
      `locked`: it waits for the password of the file. */
  phase: "opening" | "open" | "failed" | "missing" | "refused" | "locked";
  /** Why it could not be opened. */
  problem: string | null;
  /** `cut off`: the server cannot be reached and typing has been stopped. `stranded`:
      the file went on without this tab, and what was typed here could not be kept.
      `loading`: the old editor is still on screen and takes nothing any more, until the
      file is loaded again. */
  notice: "cut off" | "loading" | "stranded" | null;
  isPhone: boolean;
  /** On a phone, until somebody presses "Edit". */
  isReading: boolean;
  /** It has a password, so it is only shown. The editors cannot save it with one, and
      without one it would be open to everybody who sees the file. */
  isLocked: boolean;
  /** Whether the stored file may open when what is going on in it does not. */
  canGoBack: boolean;
  /** What the file will not have any more once it is changed here, see LossBar.tsx. */
  losses: string[];
  /** The address of a link that somebody clicked, until they say what to do with it. */
  link: string | null;
}

/** The forms that are edited in place. Others open to look at, and can be copied into
    one of these. */
const EDITED = new Set(["docx", "xlsx", "pptx"]);
export const isOldFormat = (file: HqFile) => !EDITED.has(file.ext);

const WHY: Record<WhyOver, string> = {
  replaced: "This file was replaced, so it was loaded again.",
  behind:
    "Others went on in this file while HQ could not be reached, so it was loaded again.",
  away: "HQ could not be reached for a while, so this file was loaded again.",
  refused: "HQ did not take your last change, so this file was loaded again.",
  stopped: "The editor had a problem, so this file was loaded again.",
  unreached:
    "A part of the editor could not be reached, so this file was loaded again.",
};
/** An editor that stops this soon most likely stops at something in the file, and would
    do so every time. */
const SOON_MS = 10_000;
/** Falling behind this soon can happen, when somebody comes in the same moment. But it
    does not go on. */
const MOST_IN_A_ROW = 3;

export type OfficeSession = ReturnType<typeof createSession>;

export function createSession({
  file,
  version,
  readOnly,
  after,
}: {
  file: HqFile;
  version: FileVersion | null;
  readOnly: boolean;
  /** Something that has to end first. */
  after?: Promise<void>;
}) {
  const isLive = !version && !isOldFormat(file);
  const view = createStore<OfficeView>(() => ({
    phase: "opening",
    problem: null,
    notice: null,
    isPhone: isPhone(),
    isReading: isLive && !readOnly && isPhone(),
    isLocked: false,
    canGoBack: false,
    losses: [],
    link: null,
  }));
  const stage = createStage(`${titleOf(file)}, in its editor`);
  let run: (Run & { element: HTMLIFrameElement }) | null = null;
  const show = createShow({
    kind: file.kind as OfficeKind,
    stage,
    now: () => run,
  });
  const ending = createEnding({ file, readOnly, view, now: () => run });
  let isClosed = false;
  /** Another one took its place. It stays for what it still has to save, and starts no
      editor any more: that one would speak for the same tab as the one in its place. */
  let isRetired = false;
  const isOver = () => isClosed || isRetired;
  let isStarting = false;
  let openedAt = 0;
  /** How often in a row it had to be loaded again right after it was. */
  let quickly = 0;
  /** For HQ, while something does not come that the file needs. */
  const patience = createPatience();
  /** Kept for as long as the file is open here, in case it has to be loaded again. */
  let password: string | undefined;
  /** While it starts, something said that it has to start once more. */
  let once: { more: WhyOver | undefined } | null = null;

  /** What to say when HQ can be reached. While a file is loaded again, the old editor is still
      on screen and takes nothing any more. When HQ had been away meanwhile, that was said
      no more once it was back, and what somebody typed then was gone. */
  const usual = () =>
    isStarting && view.getState().phase === "open" ? "loading" : null;

  const drop = (old: typeof run) => {
    if (!old) return;
    show.over();
    old.end();
    old.element.remove();
  };

  /** Starts the editor. The one before, if any, stays on screen until this one shows
      the file. */
  async function start() {
    const before = run;
    view.setState({ canGoBack: false });
    await after;
    const address = await reaching(officeAddress());
    if (isOver()) return;
    if (!address) return view.setState({ phase: "missing" });
    const element = await stage.load(`${address}/host.html`);
    if (isOver() || !element.contentWindow) return element.remove();
    if (before) element.style.visibility = "hidden";
    const now = {
      element,
      ...createRun({
        file,
        version,
        // What is in a file with a password never gets into the list, which is on the
        // server and open to everybody who sees the file.
        isLive: isLive && !password,
        password,
        isReading: view.getState().isReading,
        tab: tabId,
        target: element.contentWindow,
        address,
        events: {
          onOver: (why) => void again(why),
          onCutOff: (on) => view.setState({ notice: on ? "cut off" : usual() }),
          onLink: (link) => view.setState({ link }),
          onPresenting: (on) => on || show.over(),
        },
      }),
    };
    run = now;
    // Two lists of one tab would each take the other for gone.
    before?.list?.stop();
    try {
      view.setState(await now.open());
    } catch (err) {
      view.setState({ canGoBack: now.isFromList() && !isUnreached(err) });
      drop(now);
      if (run === now) run = before;
      throw err;
    }
    if (isOver()) return;
    drop(before);
    element.style.visibility = "";
    openedAt = Date.now();
    view.setState({ phase: "open", problem: null, notice: null });
    showSaving();
  }

  /** Tries until the file is open, or cannot be opened. What does not come may come a moment
      later, and nobody has to hear of that: it goes on opening. */
  async function open() {
    isStarting = true;
    try {
      for (;;) {
        once = null;
        try {
          return await start();
        } catch (err) {
          // Somebody replaced it in the very moment it was being opened, or HQ was gone.
          if (!(err instanceof ListOver) && !isUnreached(err)) throw err;
          // The one that did not open may have said that HQ cannot be reached.
          view.setState({ notice: usual() });
          if (!(await patience.next())) throw unreached();
          if (isOver()) return;
        }
      }
    } catch (err) {
      const { code, message } = err as OfficeProblem;
      if (isOver() || code === "closed") return;
      if (code === "protected") return lock(message);
      console.error("[files]", err);
      fail(message);
    } finally {
      isStarting = false;
      if (once) void again(once.more);
    }
  }

  const fail = (problem: string) => {
    drop(run);
    run = null;
    view.setState({ phase: "failed", problem, notice: null, link: null });
  };

  /** Waits for the password. Until then nobody is in the file. */
  const lock = (problem: string) => {
    drop(run);
    run = null;
    const isWrong = password !== undefined;
    view.setState({
      phase: "locked",
      notice: null,
      isLocked: true,
      problem: isWrong ? problem : null,
    });
    if (isLive && !isWrong)
      officeApi(file.id, tabId)
        .leave()
        .catch(() => {});
  };

  /** Loads the file again. What only this tab had is kept in a copy first. */
  async function again(why?: WhyOver) {
    if (isOver()) return;
    if (isStarting) {
      once = { more: why };
      return;
    }
    isStarting = true;
    view.setState({ notice: "loading" });
    quickly = Date.now() - openedAt < SOON_MS ? quickly + 1 : 0;
    if (quickly === 0) patience.renew();
    const isHopeless =
      (why === "stopped" && quickly > 0) ||
      (why === "behind" && quickly >= MOST_IN_A_ROW);
    try {
      // The list still takes what the editor gave it before it stopped.
      if (why === "stopped" || why === "unreached") await run?.list?.settled();
      await run?.saver?.rescue(why === "replaced");
    } catch (err) {
      console.error("[files]", err);
      isStarting = false;
      return view.setState({ notice: "stranded" });
    }
    if (isHopeless) {
      isStarting = false;
      view.setState({ canGoBack: true });
      return fail("The editor stops when it shows this file.");
    }
    if (why === "unreached" && !(await patience.next())) {
      isStarting = false;
      return fail(unreached().message);
    }
    await open();
    if (why && !isOver() && view.getState().phase === "open") toast(WHY[why]);
  }

  const showSaving = () => {
    if (run?.saver) run.saver.show();
    else showNothingToSave(file.id);
  };

  const warn = (e: BeforeUnloadEvent) => {
    if (run?.saver?.isUnsent()) e.preventDefault();
  };
  window.addEventListener("beforeunload", warn);
  const setReading = (isReading: boolean) => {
    if (isReading === view.getState().isReading) return;
    view.setState({ isReading });
    run?.setReading(isReading);
  };
  // On a larger window there is no "Edit" to press.
  const stopFollowing = followPhone((on) => {
    view.setState({ isPhone: on });
    if (!on) setReading(false);
  });
  const refusal = tooLarge(file, version);
  if (refusal) view.setState({ phase: "refused", problem: refusal });
  else void open();

  const ask = () => {
    if (!run || view.getState().phase !== "open")
      throw new Error("The file is still opening. Try again in a moment.");
    return run.frame;
  };

  /** Shows a place and selects what is there. */
  async function goTo(place: Place) {
    const isThere = await run?.frame.ask("goTo", place).catch(() => true);
    if (isThere === false)
      toast("That is no longer in the file.", { id: "office gone" });
  }

  return {
    view,
    stage,
    /** Whether this is the file itself, which others may have open as well. */
    isLive,
    readOnly,
    /** After it could not be opened, or to give up what could not be kept. */
    retry() {
      patience.renew();
      view.setState({ problem: null, notice: null });
      if (view.getState().phase !== "open") view.setState({ phase: "opening" });
      void open();
    },
    unlock(given: string) {
      password = given;
      view.setState({ phase: "opening", problem: null });
      void open();
    },
    /** Throws away what everybody did in the file since it was stored last, when no
        editor can show it. Otherwise one mistake in there, of an editor or on purpose,
        would keep everybody out of the file for good. */
    async goBack() {
      const { current } = await fileApi.history(file.id);
      if (current) await fileApi.restore(file.id, current);
      this.retry();
    },
    closeLink: () => view.setState({ link: null }),
    showSaving,
    setReading,
    focus() {
      run?.element.focus();
      run?.frame.tell("focus");
    },

    /** Shows the slides, see show.ts. Other files have nothing to show. */
    present: show.canPresent ? show.present : undefined,
    selection: () => run?.selection() ?? null,
    /** Starts a comment on what is selected. Whether anything was. */
    comment: () => Boolean(run?.selection() && run.comment()),
    /** The same, or else on where the cursor is. */
    commentHere: () => run?.comment(),
    goTo,
    /** @param spot what a link says, see spots.ts */
    goToSpot(spot: string) {
      const place = placeIn(file.kind as OfficeKind, spot);
      if (place) void goTo(place);
    },
    read: async () => ask().ask("read"),
    async apply(steps: unknown[]) {
      const whole = await withPictures(steps as OfficeStep[]);
      const frame = ask();
      // The file can be loaded again meanwhile, and the new editor knows nothing of this.
      const saver = run?.saver;
      // On a phone the file is open to read, so that a finger changes nothing. What they
      // ask an agent for is meant, so it does not have to wait for "Edit".
      run?.setReading(false);
      try {
        const said = await frame.ask("run", whole);
        return ((await saver?.confirmed(said)) ?? said).join("\n");
      } finally {
        run?.setReading(view.getState().isReading);
      }
    },
    /** The file as the editors save it. */
    written: async () => (await ask().ask("exportFile")).bytes,
    /** Whoever may only look has nothing to write, and the server would not take it. */
    flush: async () => (readOnly ? undefined : run?.saver?.flush()),
    /** As the editor lays it out, with what was typed a moment ago. */
    pdf: async () =>
      new Blob([await ask().ask("pdf")], { type: "application/pdf" }),

    finish: ending.finish,
    /** Another editor takes its place, so this one does not come back into the list. */
    retire() {
      isRetired = true;
      return ending.handOverList();
    },
    saveRest: ending.saveRest,
    end() {
      isClosed = true;
      window.removeEventListener("beforeunload", warn);
      stopFollowing();
      drop(run);
      show.remove();
      stage.remove();
    },
    leaveList: () => officeApi(file.id, tabId).leave(),
  };
}
