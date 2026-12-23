import { toast } from "sonner";
import { onRealtime } from "../../platform/realtime";
import { fileApi } from "../api";
import type { SaveState } from "../screen/useOpenFile";
import { type HqFile, titleOf } from "../types";
import { fileActions } from "../useFiles";
import { copyBeside } from "./copyBeside";
import { createPauses, isRefusal } from "./refusal";
import { sameBytes } from "./sameBytes";
import { showSave, tellNotSaved } from "./saveState";

/* Saves files that are bytes: PDFs, text and office files. Pages save themselves in
   another way, because several people type in one at the same moment.

   Everything saves by itself, a moment after the last change. Each save says which
   one it was made from, so the server refuses it when someone else saved since. The
   person then chooses, and neither version is ever lost.

   What is not saved yet is only in this tab, so closing the tab asks first. */

type Bytes = Blob | ArrayBuffer | Uint8Array;

export interface SaverOptions {
  /** As it was when its bytes were loaded. */
  file: HqFile;
  /** The whole file as it is on screen now. */
  read: () => Bytes | Promise<Bytes>;
  /** Someone else saved while there are changes here. Ask which to keep, with
      ConflictDialog. Nothing is saved until then. */
  onConflict: () => void;
  /** Someone else saved and nothing here is waiting. Load the file again, then call
      `loaded`. */
  onNewer?: () => void;
  pauseMs?: number;
  longestMs?: number;
}

export type Saver = ReturnType<typeof createSaver>;

const PAUSE_MS = 1_500;
/** Someone who never pauses still has their work saved this often. */
const LONGEST_MS = 15_000;

const CHANGED = "Someone else changed this file";

const toBlob = (bytes: Bytes) =>
  bytes instanceof Blob ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>]);

/** Starts looking after a file. Call `close` when its editor goes away. */
export function createSaver({
  file,
  read,
  onConflict,
  onNewer,
  pauseMs = PAUSE_MS,
  longestMs = LONGEST_MS,
}: SaverOptions) {
  /** The save this tab has on screen. */
  let rev = file.rev;
  /** The newest one anyone made. */
  let newest = file.rev;
  /** When the first change was made that no save has yet. */
  let since: number | null = null;
  let sending: Promise<void> | null = null;
  /** What was sent when the connection broke. HQ may have it all the same. */
  let unanswered: Blob | null = null;
  let conflicted = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pauses = createPauses();

  const tell = (save: SaveState, problem?: string) => {
    if (!closed) showSave(file.id, save, problem);
  };

  const sendIn = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void send().catch(() => {}), Math.max(0, ms));
  };
  const sendSoon = () => {
    if (since !== null && !conflicted)
      sendIn(Math.min(pauseMs, since + longestMs - Date.now()));
  };

  const conflict = () => {
    conflicted = true;
    clearTimeout(timer);
    tell("failed", CHANGED);
    if (!closed) onConflict();
  };

  const compare = () => {
    if (sending || conflicted || newest <= rev) return;
    if (since !== null) conflict();
    else if (!closed) onNewer?.();
  };

  const saved = (now: HqFile) => {
    rev = now.rev;
    newest = Math.max(newest, rev);
    pauses.reset();
    fileActions.put(now);
    if (since === null) tell("saved");
    else sendSoon();
  };

  /** The server answers the same when the file is in the trash. */
  const savedByOthers = async () => {
    try {
      newest = Math.max(newest, (await fileApi.get(file.id)).rev);
    } catch (err) {
      if (!isRefusal(err)) sendIn(pauses.next());
    }
    return newest > rev;
  };

  /** Whether the save that is newer than ours is ours, and only its answer got lost.
      People used to be asked to choose between their work and somebody else's, and both
      were their own. */
  const isOurs = async () => {
    if (!unanswered) return false;
    const there = await fileApi.bytes(file.id).catch(() => null);
    return there !== null && sameBytes(there, unanswered);
  };

  const attempt = async (): Promise<void> => {
    const from = since ?? Date.now();
    since = null;
    tell("saving");
    let bytes: Blob | null = null;
    try {
      bytes = toBlob(await read());
      const now = await fileApi.save(file.id, bytes, { rev });
      unanswered = null;
      saved(now);
    } catch (err) {
      since = from;
      const { message } = err as Error;
      if (!isRefusal(err)) {
        unanswered = bytes ?? unanswered;
        tell("failed", `Not saved yet. ${message}`);
        sendIn(pauses.next());
      } else if (err.status === 409 && (await savedByOthers())) {
        if (await isOurs()) {
          unanswered = null;
          rev = newest;
          return attempt();
        }
        conflict();
      }
      // Only another change makes it worth asking again.
      else tell("failed", `Not saved. ${message}`);
      throw err;
    }
  };

  /** Never two at a time. What changes during a save goes with the next one. */
  const send = () => {
    clearTimeout(timer);
    sending ??= attempt().finally(() => {
      sending = null;
      compare();
    });
    return sending;
  };

  const flush = async () => {
    while (sending || since !== null) {
      if (conflicted) throw new Error(CHANGED);
      await send();
    }
  };

  /** What was waiting still is when the choice could not be carried out. */
  const settle = async (choice: () => Promise<HqFile>) => {
    const from = since;
    since = null;
    try {
      const made = await choice();
      conflicted = false;
      return made;
    } catch (err) {
      since = from ?? since;
      throw err;
    }
  };

  /** Theirs stays the file. What is here becomes a file of its own beside it. */
  const keepAsCopy = async () => {
    const mine = await settle(async () => {
      const bytes = toBlob(await read());
      const copy = await copyBeside(file);
      return fileApi.save(copy.id, bytes, { rev: copy.rev });
    });
    fileActions.put(mine);
    if (!closed) onNewer?.();
    return mine;
  };

  /** Mine becomes the file. Theirs stays in its history: this goes in as an upload,
      because an edit soon after theirs would share one entry with it. */
  const putOnTop = async () => {
    saved(
      await settle(async () =>
        fileApi.save(file.id, toBlob(await read()), {
          rev: null,
          upload: true,
        }),
      ),
    );
  };

  const stops = [
    onRealtime("connected", () => {
      if (since !== null && !conflicted) void send().catch(() => {});
    }),
  ];
  const warn = (e: BeforeUnloadEvent) => {
    if (!sending && since === null) return;
    e.preventDefault();
    // Often done by the time they have read the question.
    void flush().catch(() => {});
  };
  window.addEventListener("beforeunload", warn);
  const stop = () => {
    clearTimeout(timer);
    window.removeEventListener("beforeunload", warn);
    for (const end of stops) end();
  };

  /** Until it is saved somewhere. Throws only when the server refuses. */
  const finish = async (): Promise<void> => {
    const hadConflict = conflicted;
    try {
      if (!hadConflict) return await flush();
      const mine = await keepAsCopy();
      toast(`Someone else changed ${titleOf(file)}`, {
        description: `Your version was kept as ${titleOf(mine)}.`,
      });
    } catch (err) {
      if (conflicted && !hadConflict) return finish();
      if (isRefusal(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, pauses.next()));
      return finish();
    }
  };

  return {
    /** Whether anything here is not saved yet. */
    isWaiting: () => sending !== null || since !== null,

    /** Whether what is on screen is what the file is, as far as this tab knows. */
    isCurrent: () => sending === null && since === null && newest <= rev,

    /** Call after every change. */
    changed() {
      since ??= Date.now();
      if (conflicted) {
        // They closed the question. Once they pause, it is asked again.
        clearTimeout(timer);
        timer = setTimeout(onConflict, pauseMs);
        return;
      }
      tell("saving");
      if (!sending) sendSoon();
    },

    /** Saves now what is waiting. Throws when that did not work. */
    flush,

    /** Call with the file's `rev` whenever it changes. Our own saves come by here
        too and are told apart. */
    heard(theirs: number) {
      newest = Math.max(newest, theirs);
      compare();
    },

    /** The file was loaded again and shows this save. */
    loaded(now: number) {
      rev = now;
      newest = Math.max(newest, now);
      since = null;
      conflicted = false;
      clearTimeout(timer);
      tell("saved");
    },

    keepAsCopy,
    putOnTop,

    /** The editor goes away. Saves what is waiting, for as long as that takes, while
        the person goes on elsewhere in HQ. */
    async close() {
      if (closed) return;
      if (!sending && since === null) {
        closed = true;
        return stop();
      }
      // Read now, because soon there is no editor to read from.
      const last = (async () => toBlob(await read()))();
      read = () => last;
      closed = true;
      try {
        // Without the bytes there is nothing to try again with.
        await last;
        await finish();
      } catch (err) {
        tellNotSaved(file, await last.catch(() => null), err);
      } finally {
        since = null;
        stop();
      }
    },
  };
}
