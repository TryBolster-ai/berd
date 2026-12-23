import type { FileVersion, HqFile } from "../../types";
import type { OfficeKind } from "./conversation";

/* How large a file may be to be opened in the browser. The editor has all of it in memory,
   several times over while it reads it. A workbook of 35 MB with three million cells takes
   20 seconds and 800 MB. Far above that the tab dies, along with whatever else is open in
   it, so HQ says no before. Pictures weigh less than cells. */

const MB = 1_000_000;
const LARGEST: Record<OfficeKind, number> = {
  document: 75 * MB,
  slides: 75 * MB,
  sheet: 50 * MB,
};

/** Why this file is not opened, in words for the person. Null when it can be. */
export function tooLarge(file: HqFile, version: FileVersion | null) {
  const size = (version ?? file).size ?? 0;
  const largest = LARGEST[file.kind as OfficeKind];
  if (size <= largest) return null;
  return `It is ${Math.round(size / MB)} MB, and only files up to ${largest / MB} MB open here. You can download it and open it on your computer.`;
}
