import type { FileKind, HqFile } from "../types";
import type { Draw } from "./drawing/types";

/* How each kind of file is shown small. Pages and text files show their first lines and
   databases their first rows. Everything else is a picture that some browser drew. */

/**
 * What draws a file. Its code is loaded when there is one to draw: never to show a
 * folder, because the engine for PDFs alone is larger than the rest of HQ.
 *
 * For another kind, add a line here with a function that puts the file on a canvas, see
 * `Draw`. All else follows: when it is drawn, how small it gets, who may see it and
 * that it goes when the file changes. An editor that has the file on screen anyway can
 * hand over a canvas itself, see `givePreview` in making.ts. Until then Word, Excel and
 * PowerPoint files show their icon.
 */
const DRAWN: Partial<Record<FileKind, () => Promise<Draw>>> = {
  image: async () => (await import("./drawing/picture")).drawPicture,
  pdf: async () => (await import("./drawing/pdf")).drawPdf,
  video: async () => (await import("./drawing/video")).drawVideo,
};

/** A table of text opens as a spreadsheet, but what is in it are words. */
export const isTextTable = ({ ext }: Pick<HqFile, "ext">) =>
  ext === "csv" || ext === "tsv";

export const isPlainText = (file: Pick<HqFile, "kind" | "ext">) =>
  file.kind === "text" || isTextTable(file);

export const drawerOf = (file: HqFile) =>
  isPlainText(file) ? undefined : DRAWN[file.kind];
