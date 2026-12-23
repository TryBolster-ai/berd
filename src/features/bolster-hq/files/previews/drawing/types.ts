import type { HqFile } from "../../types";

/** Puts what a file looks like on a canvas, about as large as frame.ts says. Null when
    there is nothing to see. It may fail: the file then shows its icon. */
export type Draw = (input: {
  file: HqFile;
  /** What is in it. Null for a video that nobody has loaded: the browser's own player
      gets the parts it needs. */
  data: Blob | null;
  /** It took too long. */
  signal: AbortSignal;
}) => Promise<HTMLCanvasElement | null>;
