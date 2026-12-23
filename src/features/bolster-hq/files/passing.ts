import type { HqFile } from "./types";

/**
 * What is in a file, on its way between this browser and HQ.
 *
 * - With `file`: it was sent, and this is the file as it is since.
 * - With `data` alone: it was asked for. Null when the browser's own player fetches it.
 */
export type Passing =
  | { file: HqFile; data: Blob | ArrayBuffer | Uint8Array<ArrayBuffer> }
  | { id: string; data: Promise<Blob> | null };

type Listener = (passing: Passing) => void;
const listeners = new Set<Listener>();

/* Someone who opens a PDF has loaded all of it. Whatever else can be made of it, such as
   the small picture in the grid, is made of that, instead of loading it a second time.
   So `fileApi` says what goes by, and does not have to know who listens. Earlier
   versions are left out: nothing is made of those. */
export const passing = {
  on(listener: Listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  tell(what: Passing) {
    for (const listener of listeners) listener(what);
  },
};
