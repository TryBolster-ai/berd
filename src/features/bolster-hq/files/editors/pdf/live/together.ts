import { stringifySyncChange } from "@embedpdf/engine-core";
import type { Viewer } from "@embedpdf/viewer-react";
import { fileApi } from "../../../api";
import { tabId } from "../../../screen/presence";
import { useOpenFile } from "../../../screen/useOpenFile";
import { fileActions } from "../../../useFiles";
import { isRefusal } from "../../refusal";
import type { FieldValue } from "../viewerTypes";
import { createLiveList, ListOver } from "./list";
import { type LiveStart, liveApi } from "./liveApi";
import { createNotes, type Note } from "./notes";
import { createValues, type Values } from "./values";

/* Several people in one PDF at the same moment. Everyone opens the same bytes, and
   what each does to the pages and the form goes to the others through HQ's list. */

interface Body {
  notes: string[];
  values: Values;
}

export interface TogetherOptions {
  fileId: string;
  /** The whole PDF as it is on screen. */
  read: () => Promise<Blob>;
  /** Whether something of this person is not in the list yet. */
  onWaiting: (waiting: boolean, problem: string | null) => void;
  /** The bytes that everyone has open were replaced. Join again. */
  onOver: () => void;
  /** Someone started to edit, so there is something to join now. */
  onStarted: () => void;
  /** The list does not take a change, such as a picture that is too large for it. */
  onRefused: () => void;
}

const OFFLINE = "Not saved yet. The HQ server could not be reached";
/** Someone else is preparing the bytes to start from. */
const BASE_MS = 1_000;
const MOST_TRIES = 10;
/** Whoever is there already shares what they have on screen first. */
const HEAD_START_MS = 400;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type Together = ReturnType<typeof createTogether>;

export function createTogether({
  fileId,
  read,
  onWaiting,
  onOver,
  onStarted,
  onRefused,
}: TogetherOptions) {
  const api = liveApi(fileId, tabId);
  /** From joining until leaving. What someone does then has to reach the others. */
  let on = false;
  /** They have the same bytes open as everyone in the list. */
  let ready = false;
  let outbox: Note[] = [];
  /** What others did since the pages were changed here, which does not fit any more. */
  let missed: Note[] = [];
  let filled: Values = {};
  let sending: Promise<void> | null = null;
  let reachable = true;
  /** This tab is the one that replaces the file, so that is no news to it. */
  let replacing = false;
  /** Told once the bytes to start from are there. */
  let started: (() => void) | null = null;

  const isWaiting = () =>
    on &&
    (sending !== null || outbox.length > 0 || Object.keys(filled).length > 0);
  const tell = () => {
    if (on) onWaiting(isWaiting(), reachable ? null : OFFLINE);
  };

  const list = createLiveList({
    fileId,
    clientId: tabId,
    api,
    async onChange(body) {
      const { notes: texts, values: theirs } = body as Body;
      missed.push(...(await notes.take(texts)));
      await values.take(theirs);
    },
    onBase: () => started?.(),
    onSave: () => void write().catch(() => {}),
    onOver: () => {
      if (replacing) return;
      ready = false;
      // Whoever replaced the file had them.
      missed = [];
      onOver();
    },
    onReachable: (now) => {
      if (now === reachable) return;
      reachable = now;
      tell();
    },
  });

  const notes = createNotes({
    onMine: (note) => {
      if (!on) return;
      outbox.push(note);
      void send();
    },
    before: () => list.settled(),
  });
  const values = createValues((mine) => {
    if (!on) return;
    filled = { ...filled, ...mine };
    void send();
  });

  /** Everything that waits, as one entry. */
  const sendAll = async () => {
    while (ready && (outbox.length > 0 || Object.keys(filled).length > 0)) {
      const now = { notes: outbox, values: filled };
      outbox = [];
      filled = {};
      try {
        await list.send({
          notes: now.notes.map((n) => stringifySyncChange(n)),
          values: now.values,
        } satisfies Body);
      } catch (err) {
        outbox = [...now.notes, ...outbox];
        filled = { ...now.values, ...filled };
        throw err;
      }
    }
  };
  const send = () => {
    sending ??= sendAll().finally(() => {
      sending = null;
      tell();
    });
    tell();
    return sending.catch((err) => {
      if (isRefusal(err)) onRefused();
      else if (!(err instanceof ListOver)) throw err;
    });
  };

  const write = async () => {
    // Notes that did not fit here are not on screen, so not in the file either.
    if (!ready) return;
    await list.write(read);
    fileActions.put(await fileApi.get(fileId));
  };

  const reopen = () => {
    notes.reopen();
    values.reopen();
  };

  /** So that HQ asks somebody else for the whole file. This tab may still have the file
      screen open, with an earlier version on it, and then stays one of the visitors. */
  const goAway = async () => {
    const here = { clientId: tabId };
    await fileApi.presence(fileId, { ...here, leaving: true }).catch(() => {});
    if (useOpenFile.getState().fileId === fileId)
      await fileApi.presence(fileId, here).catch(() => {});
  };

  /** Goes on alone. */
  const leave = () => {
    on = false;
    ready = false;
    outbox = [];
    missed = [];
    filled = {};
    list.leave();
  };

  return {
    connection: notes.connection,
    /** Whether there is something to join. */
    async isShared() {
      const { others } = await fileApi.presence(fileId, { clientId: tabId });
      if (others.length === 0) return api.isBegun();
      await wait(HEAD_START_MS);
      return true;
    },
    isOn: () => on,
    isWaiting,

    /**
     * Goes into the PDF with the others.
     *
     * @param mine the bytes this person has open, when everything they changed since
     *   can be told to the others. Then nothing on their screen has to load again.
     * @returns the bytes to open, null to stay with `mine`, or "nobody" when there is
     *   nobody to go on with. Someone who may only look is told when that changes.
     */
    async join(mine: Blob | null): Promise<Blob | null | "nobody"> {
      on = true;
      ready = false;
      const prepare = (base: LiveStart["base"]) => {
        if (base !== "make" || !mine) reopen();
      };
      let { base } = await list.join(prepare);
      for (let tries = 0; base === "wait"; tries++) {
        // Their computer may have stopped. The server only notices after a while.
        if (tries === MOST_TRIES) {
          leave();
          return "nobody";
        }
        await new Promise<void>((resolve) => {
          started = resolve;
          setTimeout(resolve, BASE_MS);
        });
        base = (await list.join(prepare)).base;
      }
      started = null;
      if (base === "alone") {
        started = onStarted;
        return "nobody";
      }
      if (base === "make" && mine) {
        await list.putBase(mine);
        ready = true;
        outbox.unshift(...(await notes.all()));
        filled = { ...values.all(), ...filled };
        void send();
        return null;
      }
      if (base === "make") await list.putBase(await fileApi.bytes(fileId));
      return list.base();
    },

    /** The bytes of the file are about to be opened again. */
    reopen,
    /** The bytes that `join` gave are open. */
    async opened(viewer: Viewer) {
      await values.opened(viewer);
      if (!on || ready) return;
      ready = true;
      const kept = outbox;
      outbox = [];
      outbox = [...(await notes.carryOver(kept)), ...outbox];
      await values.take(filled);
      void send();
    },
    fillIn: (field: string, value: FieldValue) => values.changed(field, value),

    /** Everything this person did is in the list, and the file as well. */
    async flush() {
      if (!reachable) throw new Error(OFFLINE);
      await send();
      if (list.isUnwritten()) await write();
    },

    /**
     * Replaces the file, with the changes that cannot be told to the others as notes
     * and values. Nobody can write in between. Afterwards everyone opens it again.
     */
    async replace(save: () => Promise<void>) {
      await list.turn();
      await list.settled();
      replacing = true;
      try {
        await save();
      } finally {
        replacing = false;
      }
      ready = false;
      list.leave();
      filled = {};
      // Those are not in the file yet.
      outbox = missed;
      missed = [];
    },

    /** Whether someone has to write the file before the last one leaves. */
    isLeftToUs: () => ready && list.isLeftToUs(),
    leave,
    /** The PDF closes. What waits still goes to the others. */
    async stop() {
      if (on) {
        await send();
        await goAway();
      }
      list.stop();
    },
  };
}
