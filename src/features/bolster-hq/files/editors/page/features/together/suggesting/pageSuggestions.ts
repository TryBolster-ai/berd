import { create } from "zustand";
import type { Change } from "./changes";

/** What is suggested in an open page, and what can be done with it. */
export interface PageSuggestions {
  changes: Change[];
  show: (change: Change | null) => void;
  settle: (accept: boolean, which: Change | { id: string } | "all") => void;
}

/* Apart from the editor, so that the agent's panel can offer to accept what the agent
   suggested without knowing anything of pages. */
export const usePageSuggestions = create<
  Record<string, PageSuggestions | undefined>
>(() => ({}));
