import type { EditorState } from "@tiptap/pm/state";
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import * as Y from "yjs";

/* A place in a page that stays right while others type before it. Kept as JSON, for
   comments in the database and for showing people where the others are. */

export type Place = unknown;

export interface Range {
  from: number;
  to: number;
}

/** What a comment on a page keeps. The text is there to read after it was deleted, and
    to find it again after it was moved, which Yjs sees as deleting and typing it. */
export interface PageAnchor {
  quote: string;
  at: { from: Place; to: Place };
}

export function placeOf(state: EditorState, pos: number): Place | null {
  const sync = ySyncPluginKey.getState(state);
  if (!sync?.binding) return null;
  return Y.relativePositionToJSON(
    absolutePositionToRelativePosition(pos, sync.type, sync.binding.mapping),
  );
}

export function posOf(state: EditorState, place: Place): number | null {
  const sync = ySyncPluginKey.getState(state);
  if (!sync?.binding || !place) return null;
  try {
    const pos = relativePositionToAbsolutePosition(
      sync.doc,
      sync.type,
      Y.createRelativePositionFromJSON(place),
      sync.binding.mapping,
    );
    return pos === null ? null : Math.min(pos, state.doc.content.size);
  } catch {
    // Written by something else, or in a page that was replaced.
    return null;
  }
}

export function anchorOf(
  state: EditorState,
  { from, to }: Range,
): PageAnchor | null {
  const start = placeOf(state, from);
  const end = placeOf(state, to);
  if (!start || !end) return null;
  return {
    quote: state.doc.textBetween(from, to, "\n", " "),
    at: { from: start, to: end },
  };
}

export const isPageAnchor = (value: unknown): value is PageAnchor =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as PageAnchor).quote === "string" &&
  typeof (value as PageAnchor).at === "object";

/** Where the anchor is now, or null when its text is gone. */
export function rangeOf(state: EditorState, anchor: PageAnchor): Range | null {
  const from = posOf(state, anchor.at?.from);
  const to = posOf(state, anchor.at?.to);
  if (from !== null && to !== null && to > from) return { from, to };
  return anchor.quote ? findText(state, anchor.quote, from ?? 0) : null;
}

/** The same text in one block, the one nearest to where it was. */
function findText(
  state: EditorState,
  quote: string,
  near: number,
): Range | null {
  let best: Range | null = null;
  state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, "\n", " ");
    for (let at = text.indexOf(quote); at >= 0; ) {
      const from = pos + 1 + at;
      if (!best || Math.abs(from - near) < Math.abs(best.from - near))
        best = { from, to: from + quote.length };
      at = text.indexOf(quote, at + 1);
    }
    return false;
  });
  return best;
}
