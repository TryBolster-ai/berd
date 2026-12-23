import { HqServerError } from "../../../platform/bridge";
import { onRealtime } from "../../../platform/realtime";
import { createWritingTurn } from "../writingTurn";
import type { LiveEntry, LiveItem } from "./conversation";
import type { LiveStart, OfficeApi } from "./officeApi";

/* This tab's end of the server's list of changes: brings what is new to the frame, in
   order and without gaps, and what the frame wants to add to the server, in order and
   once. It never looks into what the changes are.

   When the server cannot be reached, everything waits here. One loop asks until it
   answers, then fetches what was missed, and only then goes on. */

const RETRY_MS = 1_500;
/** An entry we added comes back as a live event. Later than this, the event is lost. */
const ECHO_MS = 1_500;

/** Why a list is over: somebody put another file in the place of this one, others went on
    while this tab could not be reached, it was gone so long that the list was thrown
    away, or the server says no to what this tab sends, most often because the person may
    only look by now. */
export type WhyListOver = "replaced" | "behind" | "away" | "refused";

export class ListOver extends Error {
  constructor(readonly why: WhyListOver) {
    super("The file has to be loaded again");
  }
}

export interface ListEvents {
  onEntry: (entry: LiveEntry) => void;
  /** What everyone starts from is there. */
  onBase: () => void;
  /** This tab is asked to write the whole file. */
  onSave: () => void;
  onOver: (why: WhyListOver) => void;
  /** The server cannot be reached, or can be again. */
  onReachable: (reachable: boolean) => void;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const statusOf = (err: unknown) =>
  err instanceof HqServerError ? err.status : null;
/** Also while a new version of HQ starts, when something in between answers, and when an
    answer broke off after it had begun well. */
export const isUnreachable = (err: unknown) => {
  const status = statusOf(err);
  return status === null || status < 400 || status >= 500;
};

export type LiveList = ReturnType<typeof createList>;

export function createList({
  fileId,
  clientId,
  api,
  events,
}: {
  fileId: string;
  clientId: string;
  api: OfficeApi;
  events: ListEvents;
}) {
  let session: string | null = null;
  let isStopped = false;
  /** The newest entry this tab has, and the newest that changed the file. */
  let last = 0;
  let changed = 0;
  /** The newest one of this tab's own. */
  let own = 0;
  /** What is in the stored file, as far as this tab knows. */
  let written = 0;
  /** The newest entry the server spoke of, also while this tab was still asking for
      those before it. */
  let newest = { session: "", seq: 0 };
  let sent = 0;
  let unsent = 0;
  let recovering: Promise<void> | null = null;
  let adding: Promise<unknown> = Promise.resolve();
  const editors = new Map<string, boolean>();
  const turn = createWritingTurn(
    async () => session && api.stillWriting(session),
  );

  const over = (why: WhyListOver) => {
    if (!session) return;
    session = null;
    turn.end();
    events.onOver(why);
  };

  const take = (entry: LiveEntry) => {
    if (entry.seq <= last) return;
    if (entry.seq > last + 1) return void recover();
    last = entry.seq;
    if (entry.kind === "changes") {
      changed = entry.seq;
      if (entry.clientId === clientId) own = entry.seq;
    }
    if (entry.kind === "join")
      editors.set(entry.clientId, (entry.body as { canEdit: boolean }).canEdit);
    if (entry.kind === "leave") editors.delete(entry.clientId);
    // Counting goes on where this tab stopped, also after it started again.
    if (entry.clientId === clientId) sent = Math.max(sent, entry.n ?? 0);
    events.onEntry(entry);
    // The server took this tab for gone, as after a computer has slept. It is not.
    if (entry.kind === "leave" && entry.clientId === clientId) void recover();
  };

  const join = async (): Promise<LiveStart> => {
    const known = session;
    const at = await api.open(known ? { session: known, after: last } : {});
    // Another editor of this tab speaks to the server by now.
    if (isStopped) throw new ListOver("replaced");
    if (known && at.session !== known) {
      over("away");
      throw new ListOver("away");
    }
    session = at.session;
    written = Math.max(written, at.saved);
    return at;
  };

  /** Something was added after the server had put its answer together and before this
      tab had it. Nobody would speak of it again until somebody adds something else, and
      without it the server lets this tab write nothing. */
  const isMissing = () => newest.session === session && newest.seq > last;

  /** Fetches what was missed. Asks for as long as it takes. */
  const recover = () => {
    recovering ??= (async () => {
      for (;;) {
        if (!session) return;
        try {
          const { entries } = await join();
          for (const entry of entries) take(entry);
          events.onReachable(true);
          if (!isMissing()) return;
          if (entries.length === 0) await wait(RETRY_MS);
        } catch (err) {
          if (err instanceof ListOver) return;
          if (!isUnreachable(err)) return over("replaced");
          events.onReachable(false);
          await wait(RETRY_MS);
        }
      }
    })().finally(() => {
      recovering = null;
    });
    return recovering;
  };

  /** Asks until there is an answer. Throws only what the server says no to. */
  const reach = async <T>(ask: (session: string) => Promise<T>): Promise<T> => {
    for (;;) {
      await recovering;
      if (!session) throw new ListOver("replaced");
      try {
        return await ask(session);
      } catch (err) {
        const status = statusOf(err);
        if (status === 410) {
          over("behind");
          throw new ListOver("behind");
        }
        if (isUnreachable(err)) events.onReachable(false);
        // 409: the server took this tab for gone, so it has to come back first.
        else if (status !== 409) throw err;
        await recover();
      }
    }
  };

  const stops = [
    onRealtime("connected", () => {
      if (session) void recover();
    }),
    onRealtime("file_live", (data) => {
      if (data.fileId !== fileId) return;
      const entry = data.entry as LiveEntry | undefined;
      if (entry) newest = { session: String(data.session), seq: entry.seq };
      if (!session || data.session !== session) return;
      if (entry) take(entry);
      if (data.save === clientId) events.onSave();
      if (data.base === "ready") events.onBase();
      if (data.saved) written = Math.max(written, Number(data.saved));
      if (data.over) over("replaced");
    }),
  ];

  /** What goes to the server one after the other. */
  const inOrder = <T>(work: () => Promise<T>) => {
    const next = adding.then(work, work);
    adding = next.catch(() => {});
    return next;
  };

  return {
    /** Joins, or asks how things are now. */
    async open() {
      const at = await join();
      for (const entry of at.entries) take(entry);
      if (isMissing()) void recover();
      return at;
    },

    /** Resolves when the server has it. */
    send(item: LiveItem) {
      unsent++;
      return inOrder(async () => {
        sent += 1;
        const n = sent;
        const { seq } = await reach((s) => {
          const sending = api.send(s, { ...item, n });
          return item.kind === "changes" ? turn.during(sending) : sending;
        }).catch((err) => {
          // The editor waits for this one, and would never send anything again.
          over("refused");
          throw err;
        });
        if (item.done) turn.end();
        setTimeout(() => {
          if (last < seq) void recover();
        }, ECHO_MS);
      }).finally(() => {
        unsent--;
      });
    },
    /** The editor asks again by itself, so nobody waits here for the connection. */
    async mayWrite(seen: number) {
      if (recovering) return false;
      return inOrder(async () => {
        if (!session) return false;
        try {
          const granted = await api.mayWrite(session, seen);
          if (granted && session) turn.begin();
          return granted;
        } catch (err) {
          const status = statusOf(err);
          if (status === 410) over("behind");
          else if (status === 409 || isUnreachable(err)) {
            if (status !== 409) events.onReachable(false);
            void recover();
          } else over("refused");
          return false;
        }
      });
    },
    doneWriting: () =>
      void inOrder(() => {
        turn.end();
        return reach(api.doneWriting);
      }).catch(() => {}),

    base: () => reach(api.base),
    putBase: (base: Uint8Array<ArrayBuffer>) =>
      reach((s) => api.putBase(s, base)),
    media: (name: string) => reach((s) => api.media(s, name)),
    putMedia: (name: string, bytes: Uint8Array<ArrayBuffer>) =>
      reach((s) => api.putMedia(s, name, bytes)),
    async putFile(seq: number, bytes: Uint8Array<ArrayBuffer>) {
      await reach((s) => api.putFile(s, seq, bytes));
      written = Math.max(written, seq);
    },

    /** Resolves once the server can be reached and has all that was sent so far. */
    async settled() {
      await recover();
      await adding;
    },
    isUnsent: () => unsent > 0,
    isUnwritten: () => changed > written,
    /** The same, for what somebody did in this tab. */
    isOwnUnwritten: () => own > written,
    /** Whether somebody else can write the file when this tab is gone. */
    hasOtherEditors: () =>
      [...editors].some(([tab, canEdit]) => canEdit && tab !== clientId),
    isOver: () => session === null,
    stop() {
      isStopped = true;
      session = null;
      turn.end();
      for (const stop of stops) stop();
    },
  };
}
