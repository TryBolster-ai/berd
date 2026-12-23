import type { HqFile } from "../types";
import { canLoad, load, nameOf } from "./load";
import { createShelf } from "./shelf";

const shelf = createShelf(400);

/** The preview, when it is here already. */
export const peekPreview = (file: HqFile) => shelf.peek(nameOf(file));

/** Asks for the preview of a file that came into sight. Null when it has only its icon.
    Call `leave` when it is out of sight again. */
export const takePreview = (file: HqFile) =>
  canLoad(file)
    ? shelf.take(nameOf(file), (signal) => load(file, signal))
    : null;
