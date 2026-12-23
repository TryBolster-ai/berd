import { isSaved } from "./liveLists.mjs";

/* The whole file is written after a pause, or this often for someone who never
   pauses. What was typed is safe long before that, in the list. */
const PAUSE_MS = 4_000;
const LONGEST_MS = 30_000;
const SAVE_MS = 45_000;
/* A large file takes long to write, and is then written less often. */
const REST = 5;
/* How long someone waits who is about to read or replace the file. */
const SETTLE_MS = 8_000;

/** Gets the whole file written from its list, see live.mjs. Only an editor in a browser
    can do that, so one of the open ones is asked. */
export function createLiveSaving({
  db,
  lists,
  clock,
  pauseMs = PAUSE_MS,
  longestMs = LONGEST_MS,
}) {
  /** Asks one tab for the whole file: the one that typed last, or another when that
      one did not answer. */
  const ask = (s) => {
    clearTimeout(s.timer);
    s.timer = null;
    if (isSaved(s) || !lists.has(s)) return;
    const editors = [...s.members]
      .filter(([, m]) => m.canEdit)
      .map(([clientId]) => clientId)
      .sort((a, b) => (s.changedBy.get(b) ?? 0) - (s.changedBy.get(a) ?? 0));
    // Whoever comes next is asked again.
    if (editors.length === 0) {
      s.saving = null;
      return;
    }
    const last = s.saving ? editors.indexOf(s.saving.clientId) : -1;
    const clientId = editors[(last + 1) % editors.length];
    s.saving = { clientId, since: clock() };
    lists.tell(s, { save: clientId });
    s.timer = setTimeout(() => ask(s), SAVE_MS);
    s.timer.unref?.();
  };

  const soon = (s) => {
    if (isSaved(s) || s.saving) return;
    s.waitingSince ??= clock();
    const left = s.waitingSince + longestMs - clock();
    clearTimeout(s.timer);
    s.timer = setTimeout(
      () => ask(s),
      Math.max(0, Math.min(pauseMs, left), s.rest),
    );
    s.timer.unref?.();
  };

  return {
    ask,
    soon,
    /** Who wrote what is in a file that includes everything up to `seq`, or null when
        all of that is saved already. */
    writersOf(s, seq) {
      const wrote = s.wrote.filter((w) => w.seq > s.saved && w.seq <= seq);
      return wrote.length ? [...new Set(wrote.map((w) => w.userId))] : null;
    },
    /** The file has everything up to `seq` now. */
    async done(s, seq) {
      if (seq <= s.saved) return;
      await db.exec(
        "UPDATE hq_live_sessions SET saved_seq = ? WHERE file_id = ?",
        [seq, s.fileId],
      );
      s.saved = seq;
      lists.tell(s, { saved: seq });
      s.wrote = s.wrote.filter((w) => w.seq > seq);
      s.rest = s.saving ? (clock() - s.saving.since) * REST : 0;
      s.saving = null;
      s.waitingSince = null;
      clearTimeout(s.timer);
      for (const look of s.waiting) look();
      soon(s);
    },

    /** Waits until the file has what people typed up to now, for whoever is about to
        read or replace it. Gives up after `ms`, as nobody may be there to write it. */
    async settle(fileId, ms = SETTLE_MS) {
      const s = await lists.load(fileId);
      if (!s || isSaved(s)) return;
      const wanted = s.changed;
      if (!s.saving) ask(s);
      if (!s.saving) return;
      await new Promise((resolve) => {
        const stop = () => {
          clearTimeout(timer);
          s.waiting.delete(look);
          resolve();
        };
        const look = () => {
          if (!lists.has(s) || s.saved >= wanted) stop();
        };
        const timer = setTimeout(stop, ms);
        s.waiting.add(look);
      });
    },
  };
}
