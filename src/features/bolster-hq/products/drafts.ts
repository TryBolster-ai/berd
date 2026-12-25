import { create } from "zustand";
import type { Mark } from "./design/canvas/marks";

/* What someone wrote and drew for a product manager and has not sent. It is kept outside
   the pages, so that looking something up on another tab loses none of it. Chat and
   Design keep one each, because a drawing can only go from the canvas it is on. Closing
   HQ loses them, as it does HQ's other drafts, but the restart of an update does not. */

export interface Draft {
  text: string;
  pictureId: string | null;
  marks: Mark[];
}
const EMPTY: Draft = { text: "", pictureId: null, marks: [] };

export const useDrafts = create<Record<string, Draft>>(() => ({}));

export const draftKey = (productId: string, page: "chat" | "design") =>
  `${productId}:${page}`;

export const useDraft = (key: string) => useDrafts((s) => s[key] ?? EMPTY);

export const editDraft = (
  key: string,
  change: (now: Draft) => Partial<Draft>,
) =>
  useDrafts.setState((s) => {
    const now = s[key] ?? EMPTY;
    return { [key]: { ...now, ...change(now) } };
  });

/** Takes out what was sent, and leaves what was added while it went. */
export const clearSent = (key: string, sent: Draft) =>
  editDraft(key, (now) => ({
    text: now.text.startsWith(sent.text)
      ? now.text.slice(sent.text.length).trimStart()
      : now.text,
    pictureId: now.pictureId === sent.pictureId ? null : now.pictureId,
    marks: now.marks.filter((mark) => !sent.marks.includes(mark)),
  }));
