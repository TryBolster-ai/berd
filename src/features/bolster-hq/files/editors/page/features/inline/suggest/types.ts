import type { Editor, Range } from "@tiptap/core";
import type { ReactNode } from "react";
import type { OpenPage } from "../../types";

export interface Suggestion {
  key: string;
  group: string;
  label: string;
  detail?: string;
  icon: ReactNode;
  /** Makes something new. Enter never picks it by itself, only after an arrow key or
      a click, so that finishing a sentence cannot make a page. Where the trigger is
      never in a sentence (`isMeant`), Enter does pick it. */
  makes?: boolean;
  /** `range` is the character that opened the list and what was typed after it. */
  run: (editor: Editor, range: Range) => void;
}

/** What opens a list while typing, such as "@". */
export interface SuggestSource {
  trigger: string;
  /** What the list is, for screen readers. */
  label: string;
  /** Whether it can start after this character, "" being the start of a line. */
  after: (before: string) => boolean;
  /** What was typed can hold spaces, as names do. The list then closes by itself when
      a second word leads nowhere, because it was a sentence after all. */
  spaces?: boolean;
  /** Nobody types this trigger by accident. So the list stays open whatever follows,
      and Enter can make something new. */
  isMeant?: boolean;
  /** How much has to be typed before it opens. */
  least?: number;
  find: (query: string, page: OpenPage) => Suggestion[] | Promise<Suggestion[]>;
  /** What was typed names one thing exactly, such as ":smile:". */
  exact?: (query: string, page: OpenPage) => Suggestion | null;
}

export const afterSpace = (before: string) => /^$|[\s([{"'“‘/—–-]/.test(before);
