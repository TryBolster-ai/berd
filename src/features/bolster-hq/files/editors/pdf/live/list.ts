import { HqServerError } from "../../../../platform/bridge";
import { onRealtime } from "../../../../platform/realtime";
import { createPauses, isRefusal } from "../../refusal";
import { createWritingTurn } from "../../writingTurn";
import type { LiveApi, LiveEntry, LiveStart } from "./liveApi";

/* This tab's side of the list in server/files/live.mjs: takes in what others changed,
   in order and without gaps, and adds what this person changed when it is this tab's
   turn. It does not know what the changes are. */

/** Between two tries for the turn. Others hold it for as long as one request takes. */
const TURN_MS = 120;

/** The file was replaced by something else, so this list is about bytes that nobody
    has open any more. */
export class ListOver extends Error {
  constructor() {
    super("The file was replaced");
  }
}

export interface LiveListOptions {
  fileId: string;
  clientId: string;
  api: LiveApi;
  /** What someone else changed. One at a time. */
  onChange: (body: unknown) => Promise<void> | void;
  /** The bytes to start from are there. */
  onBase: () => void;
  /** This tab is asked to write the whole file. */
  onSave: () => void;
  onOver: () => void;
  /** The server cannot be reached, or can be again. */
  onReachable: (reachable: boolean) => void;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isStatus = (err: unknown, status: number) =>
  err instanceof HqServerError && err.status === status;

export type LiveList = ReturnType<typeof createLiveList>;

export function createLiveList({
  fileId,
  clientId,
  api,
  onChange,
  onBase,
  onSave,
  onOver,
  onReachable,
}: LiveListOptions) {
  let session: string | null = null;
  /** The newest entry this tab has, and the newest that changed the file. */
  let last = 0;
  let changed = 0;
  /** What is in the file as it is stored, as far as this tab knows. */
  let written = 0;
  /** How many changes came from here, also from an earlier time this tab had the file
      open. The server leaves out what it counted before. */
  let sent = 0;
  let incoming: Promise<void> = Promise.resolve();
  let catching: Promise<unknown> | null = null;
  /** The other tabs, and whether they may write the file. */
  const others = new Map<string, boolean>();

  const writing = createWritingTurn(
    async () => session && api.stillWriting(session),
  );

  const over = () => {
    if (!session) return;
    session = null;
    onOver();
  };

  const take = (entry: LiveEntry) => {
    if (entry.seq <= last) return;
    if (entry.seq > last + 1) {
      void catchUp();
      return;
    }
    last = entry.seq;
    if (entry.kind === "changes") changed = entry.seq;
    if (entry.clientId === clientId) {
      // Already on screen here, unless this tab opened the bytes again since.
      if (entry.n === null || entry.n <= sent) return;
      sent = entry.n;
    }
    if (entry.kind === "join")
      others.set(entry.clientId, (entry.body as { canEdit: boolean }).canEdit);
    if (entry.kind === "leave") others.delete(entry.clientId);
    if (entry.kind === "changes")
      incoming = incoming
        .then(() => onChange(entry.body))
        .catch((err) => console.error("[files] a change was left out", err));
  };

  const join = async (prepare?: (base: LiveStart["base"]) => void) => {
    const at = await api.open(session ? { session, after: last } : {});
    if (at.session !== session) {
      if (session) {
        over();
        throw new ListOver();
      }
      session = at.session;
      last = changed = written = sent = 0;
      incoming = Promise.resolve();
      others.clear();
    }
    prepare?.(at.base);
    for (const entry of at.entries) take(entry);
    return at;
  };

  /** After a lost connection, or when something was missed. */
  const catchUp = () => {
    if (!session) return;
    catching ??= join()
      .then(() => onReachable(true))
      .catch(() => {})
      .finally(() => {
        catching = null;
      });
    return catching;
  };

  /** Tries until the server answers. Only its refusals are thrown. */
  const reach = async <T>(ask: (session: string) => Promise<T>): Promise<T> => {
    const pauses = createPauses();
    /** The server took this tab for gone, as after a computer has slept. */
    let isGone = false;
    let cameBack = false;
    for (;;) {
      if (!session) throw new ListOver();
      try {
        if (isGone) await join();
        cameBack ||= isGone;
        isGone = false;
        const answer = await ask(session);
        onReachable(true);
        return answer;
      } catch (err) {
        if (isStatus(err, 410)) {
          over();
          throw new ListOver();
        }
        if (isStatus(err, 409) && !cameBack) isGone = true;
        else if (isRefusal(err) || err instanceof ListOver) throw err;
        else {
          cameBack = false;
          onReachable(false);
          await wait(pauses.next());
        }
      }
    }
  };

  /** Waits until this tab has everything and nobody else may write. */
  const turn = async () => {
    for (let tries = 1; ; tries++) {
      if (await reach((s) => api.mayWrite(s, changed))) return;
      await wait(TURN_MS * (1 + Math.random()));
      // What the others wrote usually comes by itself.
      if (tries % 5 === 0) await catchUp();
    }
  };

  const stops = [
    onRealtime("connected", () => void catchUp()),
    onRealtime("file_live", (data) => {
      if (data.fileId !== fileId || !session || data.session !== session)
        return;
      const entry = data.entry as LiveEntry | undefined;
      if (entry) take(entry);
      // The server took this tab for gone. It is not.
      if (entry?.kind === "leave" && entry.clientId === clientId)
        void catchUp();
      if (data.save === clientId) onSave();
      if (data.base === "ready") onBase();
      if (data.over) over();
    }),
  ];

  return {
    /** `prepare` is called before anything of the others is taken in. */
    join,
    turn,
    base: () => reach(api.base),
    putBase: (blob: Blob) => reach((s) => api.putBase(s, blob)),
    /** Resolves once everything taken in so far is on screen. */
    settled: () => incoming,

    /** Adds a change. Waits for this tab's turn and for the connection. */
    async send(body: unknown) {
      await turn();
      sent += 1;
      const n = sent;
      const { seq } = await reach((s) =>
        writing.during(api.send(s, n, changed, body)),
      ).finally(writing.end);
      // Its own event only comes a moment later.
      if (seq === last + 1) last = changed = seq;
      if (session) void api.doneWriting(session).catch(() => {});
    },

    /** Writes the whole file, as `read` gives it. */
    async write(read: () => Promise<Blob>) {
      await incoming;
      const seq = last;
      const blob = await read();
      await reach((s) => api.putFile(s, seq, blob));
      written = Math.max(written, seq);
    },

    /** Whether the stored file lacks something, with nobody else there to write it. */
    isLeftToUs: () =>
      changed > written && ![...others.values()].some((canEdit) => canEdit),
    isUnwritten: () => changed > written,

    /** Goes on without this list, for good or until `join`. */
    leave() {
      session = null;
    },
    stop() {
      session = null;
      for (const stop of stops) stop();
    },
  };
}
