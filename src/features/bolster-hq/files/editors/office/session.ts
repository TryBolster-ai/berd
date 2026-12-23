import { toast } from "sonner";
import { createStore } from "zustand";
import { tabId } from "../../screen/presence";
import { type FileVersion, type HqFile, titleOf } from "../../types";
import { showNothingToSave } from "../saveState";
import type {
  OfficeKind,
  OfficeProblem,
  OfficeStep,
  Place,
} from "./conversation";
import { ListOver } from "./list";
import { officeAddress, officeApi } from "./officeApi";
import { createRun, type Run, type WhyOver } from "./run";
import { placeIn } from "./spots";
import { createStage } from "./stage";

/* One office file that is open in this tab, from the first moment to the last. It
   does not belong to a screen, because it has to outlive it, see openFiles.ts. */

export interface OfficeView {
  phase: "opening" | "open" | "failed" | "missing";
  /** Why it could not be opened. */
  problem: string | null;
  /** `cut off`: the server cannot be reached and typing has been stopped. `stranded`:
      the file went on without this tab, and what was typed here could not be kept. */
  notice: "cut off" | "stranded" | null;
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
  stopped: "The editor had a problem, so this file was loaded again.",
};
/** An editor that stops this soon most likely stops at something in the file, and would
    do so every time. */
const SOON_MS = 10_000;

export type OfficeSession = ReturnType<typeof createSession>;

export function createSession({
  file,
  version,
  readOnly,
}: {
  file: HqFile;
  version: FileVersion | null;
  readOnly: boolean;
}) {
  const view = createStore<OfficeView>(() => ({
    phase: "opening",
    problem: null,
    notice: null,
  }));
  const stage = createStage(`${titleOf(file)}, in its editor`);
  const isLive = !version && !isOldFormat(file);
  let run: (Run & { element: HTMLIFrameElement }) | null = null;
  let isClosed = false;
  let isStarting = false;
  let openedAt = 0;
  /** While it starts, something said that it has to start once more. */
  let once: { more: WhyOver | undefined } | null = null;

  const drop = (old: typeof run) => {
    old?.end();
    old?.element.remove();
  };

  /** Starts the editor. The one before, if any, stays on screen until this one shows
      the file. */
  async function start() {
    const before = run;
    const address = await officeAddress();
    if (isClosed) return;
    if (!address) return view.setState({ phase: "missing" });
    const element = await stage.load(`${address}/host.html`);
    if (isClosed || !element.contentWindow) return element.remove();
    if (before) element.style.visibility = "hidden";
    const now = {
      element,
      ...createRun({
        file,
        version,
        isLive,
        tab: tabId,
        target: element.contentWindow,
        address,
        events: {
          onOver: (why) => void again(why),
          onCutOff: (on) => view.setState({ notice: on ? "cut off" : null }),
        },
      }),
    };
    run = now;
    // Two lists of one tab would each take the other for gone.
    before?.list?.stop();
    try {
      await now.open();
    } catch (err) {
      drop(now);
      if (run === now) run = before;
      throw err;
    }
    if (isClosed) return;
    drop(before);
    element.style.visibility = "";
    openedAt = Date.now();
    view.setState({ phase: "open", problem: null, notice: null });
    showSaving();
  }

  /** Tries until the file is open, or cannot be opened. */
  async function open() {
    isStarting = true;
    try {
      for (;;) {
        once = null;
        try {
          return await start();
        } catch (err) {
          // Somebody replaced it in the very moment it was being opened.
          if (!(err instanceof ListOver)) throw err;
        }
      }
    } catch (err) {
      if (isClosed || (err as OfficeProblem).code === "closed") return;
      console.error("[files]", err);
      fail((err as Error).message);
    } finally {
      isStarting = false;
      if (once) void again(once.more);
    }
  }

  const fail = (problem: string) => {
    drop(run);
    run = null;
    view.setState({ phase: "failed", problem, notice: null });
  };

  /** Loads the file again. What only this tab had is kept in a copy first. */
  async function again(why?: WhyOver) {
    if (isClosed) return;
    if (isStarting) {
      once = { more: why };
      return;
    }
    isStarting = true;
    const isHopeless = why === "stopped" && Date.now() - openedAt < SOON_MS;
    try {
      // The list still takes what the editor gave it before it stopped.
      if (why === "stopped") await run?.list?.settled();
      await run?.saver?.rescue();
    } catch (err) {
      console.error("[files]", err);
      run?.frame.tell("setReadOnly", true);
      isStarting = false;
      return view.setState({ notice: "stranded" });
    }
    if (isHopeless) {
      isStarting = false;
      return fail("The editor stops when it shows this file.");
    }
    await open();
    if (why && view.getState().phase === "open") toast(WHY[why]);
  }

  const showSaving = () => {
    if (run?.saver) run.saver.show();
    else showNothingToSave(file.id);
  };

  const warn = (e: BeforeUnloadEvent) => {
    if (run?.saver?.isUnsent()) e.preventDefault();
  };
  window.addEventListener("beforeunload", warn);
  void open();

  const ask = () => {
    if (!run || view.getState().phase !== "open")
      throw new Error("The file is still opening. Try again in a moment.");
    return run.frame;
  };

  return {
    view,
    stage,
    /** Whether this is the file itself, which others may have open as well. */
    isLive,
    readOnly,
    /** After it could not be opened, or to give up what could not be kept. */
    retry() {
      view.setState({ problem: null, notice: null });
      if (view.getState().phase !== "open") view.setState({ phase: "opening" });
      void open();
    },
    showSaving,
    focus() {
      run?.element.focus();
      run?.frame.tell("focus");
    },

    selection: () => run?.selection() ?? null,
    goTo: (place: Place) => run?.frame.tell("goTo", place),
    /** @param spot what a link says, see spots.ts */
    goToSpot(spot: string) {
      const place = placeIn(file.kind as OfficeKind, spot);
      if (place) run?.frame.tell("goTo", place);
    },
    read: async () => ask().ask("read"),
    async apply(steps: unknown[]) {
      const said = await ask().ask("run", steps as OfficeStep[]);
      return said.join("\n");
    },
    /** The file as the editors save it. */
    written: async () => (await ask().ask("exportFile", "listed")).bytes,
    flush: async () => run?.saver?.flush(),

    /** Resolves when nothing here is still needed. */
    async finish() {
      const { saver, list } = run ?? {};
      if (!saver || !list || view.getState().phase !== "open") return;
      // Others can write the file, but what was typed here has to get to them.
      if (saver.isUnsent() || (list.isUnwritten() && !list.hasOtherEditors()))
        await saver.flush().catch((err) => console.error("[files]", err));
    },
    end() {
      isClosed = true;
      window.removeEventListener("beforeunload", warn);
      drop(run);
      stage.remove();
    },
    leaveList: () => officeApi(file.id, tabId).leave(),
  };
}
