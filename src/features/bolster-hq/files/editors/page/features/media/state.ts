import type { Editor } from "@tiptap/core";
import { perEditor } from "../inline/common/perEditor";

/** What asks for a file or a link for a new block. */
export type AddKind =
  | "image"
  | "video"
  | "audio"
  | "file"
  | "bookmark"
  | "embed";

export interface OpenFormula {
  dom: HTMLElement;
  latex: string;
  isBlock: boolean;
  /** Saves it, or removes the formula when it is empty. `after` goes on writing. */
  done: (latex: string, after: boolean) => void;
}

interface MediaState {
  /** The picture that fills the screen. */
  picture: string | null;
  /** A small form in place of the block it will add. */
  adding: AddKind | null;
  /** A small form about a block that is there: its alt text or its address. */
  asking: { id: string; what: "alt" | "link" } | null;
  formula: OpenFormula | null;
}

export const mediaState = perEditor<MediaState>(() => ({
  picture: null,
  adding: null,
  asking: null,
  formula: null,
}));

export const openPicture = (editor: Editor, id: string) =>
  mediaState.set(editor, { picture: id });
