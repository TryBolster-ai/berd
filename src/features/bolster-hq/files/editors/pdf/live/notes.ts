import {
  EngineError,
  parseSyncChange,
  SYNC_CHANGE_FORMAT,
  SYNC_CHANGE_VERSION,
  type SyncChange,
} from "@embedpdf/engine-core";
import { type ClientSyncConnection, clientSync } from "@embedpdf/viewer-react";

/* What people draw and write on the pages, passed from one open PDF to the others.
   The PDF engine knows which of two changes to the same note is the newer one, on
   every screen the same, and leaves out what it already has. So nothing goes wrong
   when a change comes twice.

   All of it counts from the bytes that were opened, which have to be the same for
   everyone. Changes to the pages themselves break that, see `isStuck`. */

export type Note = SyncChange;
type Sync = Parameters<ClientSyncConnection["connect"]>[0]["sync"];

/** Pages were added, moved, turned or deleted, or it was signed. Until the new bytes
    are opened, no notes can go in or out. */
const isStuck = (err: unknown) =>
  err instanceof EngineError &&
  (err.details as { reason?: string } | undefined)?.reason === "needs-new-base";

const later = () => {
  let resolve: (sync: Sync) => void = () => {};
  const promise = new Promise<Sync>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

/**
 * @param onMine a note this person made or changed
 * @param before resolves once what others did so far was put in, so that the PDF
 *   appears with all of it
 */
export function createNotes({
  onMine,
  before,
}: {
  onMine: (note: Note) => void;
  before: () => Promise<unknown>;
}) {
  let opened = later();

  return {
    /** For the viewer. The same one for as long as it lives. */
    connection: clientSync(async ({ sync }) => {
      opened.resolve(sync);
      const stop = sync.onChange(onMine);
      await before();
      return stop;
    }),

    /** Other bytes are about to be opened. What comes from now on is for those. */
    reopen() {
      opened = later();
    },

    /** Puts in what someone else did. Returns what could not be put in, because the
        pages were changed here. */
    async take(texts: string[]): Promise<Note[]> {
      const sync = await opened.promise;
      const left: Note[] = [];
      for (const text of texts) {
        const note = await parseSyncChange(text);
        try {
          await sync.apply(note);
        } catch (err) {
          if (!isStuck(err)) throw err;
          left.push(note);
        }
      }
      return left;
    },

    /** Everything that is different from the bytes that were opened, as one. */
    async all(): Promise<Note[]> {
      const now = await (await opened.promise).snapshot();
      if (now.records.length === 0) return [];
      return [
        {
          ...now,
          format: SYNC_CHANGE_FORMAT,
          version: SYNC_CHANGE_VERSION,
          opId: crypto.randomUUID(),
        },
      ];
    },

    /** Puts notes made in earlier bytes of this PDF in these. Returns those that fit.
        A note on a page that is gone does not. */
    async carryOver(notes: Note[]): Promise<Note[]> {
      const sync = await opened.promise;
      const { base } = await sync.snapshot();
      const fits: Note[] = [];
      for (const note of notes) {
        const here = { ...note, base };
        try {
          const { dropped } = await sync.apply(here);
          if (dropped.length === 0) fits.push(here);
        } catch (err) {
          console.error("[files] a note could not be kept", err);
        }
      }
      return fits;
    },
  };
}
