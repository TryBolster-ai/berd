/** A line of the start of a page, as server/files/previews/pageStart.mjs picks them. */
export type PageLine =
  | { look: "heading"; level: number; text: string }
  | { look: "text" | "quote" | "code"; depth?: number; text: string }
  /** In a list. A task has `done` and no mark. */
  | {
      look: "item";
      depth: number;
      mark?: string;
      done?: boolean;
      text: string;
    }
  | { look: "cells"; isHead: boolean; cells: string[] }
  | { look: "rule" }
  /** Another file: a picture in the page, or a line that opens it. */
  | { look: "picture" | "file"; id: string };

/** What a file looks like, small. */
export type Preview =
  | { is: "picture"; data: Blob }
  | { is: "page"; lines: PageLine[] }
  | { is: "text"; text: string };
