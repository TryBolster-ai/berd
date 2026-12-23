import type { Viewer } from "@embedpdf/viewer-react";
import { fileApi } from "../../api";
import { openFileActions, useOpenFile } from "../../screen/useOpenFile";
import type { HqFile } from "../../types";
import { fileActions, fileOf } from "../../useFiles";
import { finishLater, whenFinished } from "../leaving";
import { isRefusal } from "../refusal";
import { showNothingToSave } from "../saveState";
import { createSaver, type Saver } from "../saving";
import { isResting } from "./isResting";
import type { LastingEngine } from "./lastingEngine";
import { ListOver } from "./live/list";
import { createTogether } from "./live/together";
import { createOneByOne } from "./oneByOne";
import { createScreenBytes } from "./screenBytes";
import type { FieldValue } from "./viewerTypes";
import { createWholeChanges } from "./wholeChanges";

/* Which bytes of a PDF are on screen, and how what someone changes in them is kept.

   Someone alone in a PDF saves the whole file after each pause. As soon as another
   person opens it, each sends the other what they do, so that both see it at once.
   Going from one to the other does not load anything again for the one who was there
   first.

   Pages, the outline, attached files and signatures cannot be sent that way. After
   such a change the file is saved, and everyone else opens it again where they were. */

/** Larger ones take too long to pass around. There, the file loads again when someone
    else saved it. */
const LARGEST_TOGETHER = 50 * 1024 * 1024;

/** Each save sends the whole file, so a large one is saved less often. Nothing is lost
    by that: closing the file or the tab saves first. */
const howOften = (bytes: number) => {
  const pauseMs = Math.min(20_000, Math.max(1_500, bytes / 4_000));
  return { pauseMs, longestMs: Math.max(15_000, pauseMs * 4) };
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface PdfFileOptions {
  file: HqFile;
  versionId: string | undefined;
  readOnly: boolean;
  /** Not for a look at the PDF from a list or in a page: whoever looks is not in it. */
  withOthers: boolean;
  viewer: () => Viewer | null;
  engine: LastingEngine;
  /** Show these bytes, in place of what is on screen. */
  onShow: (blob: Blob) => void;
  onProblem: (message: string | null) => void;
  onConflict: (saver: Saver) => void;
}

export type PdfFile = ReturnType<typeof createPdfFile>;

export function createPdfFile({
  file,
  versionId,
  readOnly,
  withOthers,
  viewer,
  engine,
  onShow,
  onProblem,
  onConflict,
}: PdfFileOptions) {
  let shown: Blob | null = null;
  /** The newest save this tab knows of. */
  let rev = file.rev;
  let closed = false;
  /** Someone else put other bytes in its place, which are not on screen yet. */
  let isReplaced = false;
  const screen = createScreenBytes(viewer, engine);
  const { read } = screen;
  const loading = new AbortController();

  const { next, settled } = createOneByOne(
    () => closed,
    (err) => {
      // The file was replaced, and opening that is already the next thing.
      if (err instanceof ListOver) return false;
      if (shown) console.warn("[files]", err);
      else onProblem((err as Error).message);
      return !isRefusal(err);
    },
  );

  const saver = readOnly
    ? null
    : createSaver({
        file,
        read,
        onConflict: () => saver && onConflict(saver),
        onNewer: () => void next(showFile),
        ...howOften(file.size),
      });

  const whole = createWholeChanges(() => void next(replace));
  const showSave = (isWaiting: boolean, offline: string | null) => {
    if (closed) return;
    const problem = offline ?? whole.problem();
    const isBusy = isWaiting || whole.isWaiting();
    openFileActions.setSave(
      problem ? "failed" : isBusy ? "saving" : "saved",
      problem,
    );
  };

  const together =
    withOthers && !versionId && file.size <= LARGEST_TOGETHER
      ? createTogether({
          fileId: file.id,
          read,
          onWaiting: showSave,
          onOver: () => {
            isReplaced = true;
            void next(async () =>
              // Only one can be the file, so they are asked.
              whole.isWaiting() ? saveAll() : join(false),
            );
          },
          onStarted: () => void next(() => join(false)),
          onRefused: () => changedWhole(),
        })
      : null;
  const isTogether = () => together?.isOn() ?? false;

  /** Not while they are drawing or typing. */
  const resting = async () => {
    while (shown && !closed && !isResting(viewer())) await wait(300);
  };
  const show = async (blob: Blob) => {
    await resting();
    if (closed) return;
    whole.clear();
    isReplaced = false;
    shown = blob;
    onProblem(null);
    onShow(blob);
  };

  const showFile = async () => {
    // Asked first: the bytes may then be newer than this, but never older.
    const now = fileOf(file.id)?.rev ?? rev;
    const blob = await fileApi.bytes(file.id, versionId, loading.signal);
    await resting();
    // They changed something while this was on its way.
    if (saver?.isWaiting()) return saver.heard(now);
    rev = Math.max(rev, now);
    if (saver) saver.loaded(now);
    else showNothingToSave(file.id);
    together?.reopen();
    await show(blob);
  };

  /**
   * Goes on together with everyone else who has it open.
   *
   * @param isFile what is on screen here is what the file is, so it can stay
   */
  const join = async (isFile: boolean) => {
    if (!together) return;
    if (!isTogether()) {
      await saver?.flush();
      saver?.heard((await fileApi.get(file.id)).rev);
    }
    const canStay = isFile && !whole.isOn() && saver?.isCurrent();
    const bytes = await together.join(canStay ? shown : null);
    if (bytes === "nobody") {
      if (!isFile || !shown) await showFile();
    } else if (bytes) await show(bytes);
  };

  /** Saves the whole file from now on. `from` is the save that is on screen. */
  const alone = (from: number) => {
    together?.leave();
    saver?.loaded(from);
  };

  /** What cannot be told to the others goes in the file. When that was replaced in the
      meantime, both versions are kept. */
  const saveAll = () => {
    alone(isReplaced ? 0 : (fileOf(file.id)?.rev ?? rev));
    isReplaced = false;
    saver?.changed();
  };

  const replace = async () => {
    if (!together || !isTogether() || !whole.isWaiting()) return;
    try {
      await together.replace(() =>
        whole.carry(async () => {
          const now = await fileApi.save(file.id, await read(), { rev: null });
          rev = now.rev;
          fileActions.put(now);
        }),
      );
    } catch (err) {
      if (err instanceof ListOver) throw err;
      whole.failed(err);
      return showSave(true, null);
    }
    if (closed) return;
    if (useOpenFile.getState().visitors.length || together.isWaiting())
      await join(false);
    else alone(rev);
  };

  const changedWhole = () => {
    whole.start();
    if (!isTogether()) return saver?.changed();
    showSave(true, null);
    whole.saveSoon();
  };

  /** Whether something here is neither in the file nor with someone who saves it. */
  const isLeft = () =>
    !readOnly &&
    isTogether() &&
    (whole.isWaiting() || together?.isWaiting() || together?.isLeftToUs());

  const warn = (e: BeforeUnloadEvent) => {
    if (
      screen.isTyping() ||
      together?.isWaiting() ||
      (isTogether() && whole.isWaiting())
    )
      e.preventDefault();
  };
  window.addEventListener("beforeunload", warn);

  const open = async () => {
    if (shown) return;
    await whenFinished(file.id);
    try {
      if (await together?.isShared()) await join(true);
    } catch (err) {
      console.warn("[files]", err);
      together?.leave();
    }
    if (!shown) await showFile();
  };
  void next(open);

  return {
    /** For the viewer. */
    sync: together?.connection,
    opened: (now: Viewer) => void together?.opened(now),

    changedNotes() {
      whole.count();
      if (!isTogether()) saver?.changed();
      // On changed pages, nobody can be told of them.
      else if (whole.isOn()) changedWhole();
    },
    changedValue(field: string, value: FieldValue) {
      whole.count();
      together?.fillIn(field, value);
      if (!isTogether()) saver?.changed();
    },
    changedRest() {
      whole.count();
      changedWhole();
    },

    typing: screen.typing,

    /** The file has a new `rev`, made here or elsewhere. */
    heard(now: number) {
      if (isTogether()) rev = Math.max(rev, now);
      else if (saver) saver.heard(now);
      else if (now > rev && !versionId) void next(showFile);
    },
    /** Someone else has it open now. */
    met() {
      void next(async () => {
        if (!isTogether()) await join(true);
      });
    },
    retry: () => void next(open),

    async flush() {
      if (readOnly) return;
      if (screen.isTyping()) await read();
      if (!together || !isTogether()) return saver?.flush();
      await next(replace);
      if (whole.isWaiting())
        throw new Error(whole.problem() ?? "The changes could not be saved");
      if (isTogether()) await together.flush();
    },

    /** Call while the viewer is still there, to read from it what is left to save. */
    close() {
      closed = true;
      screen.close();
      whole.stopWaiting();
      loading.abort();
      const finish = async () => {
        if (isLeft()) {
          screen.keep();
          // Part of it may be on its way.
          await settled();
          if (together?.isWaiting()) await together.stop();
          if (isLeft()) saveAll();
        }
        void together?.stop();
        await saver?.close();
      };
      const done = finish().finally(() =>
        window.removeEventListener("beforeunload", warn),
      );
      finishLater(file.id, done);
    },
  };
}
