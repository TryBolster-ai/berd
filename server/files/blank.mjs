import fs from "node:fs";
import { mimeOf, NEW_KINDS } from "./kinds.mjs";

/** What a new document, spreadsheet or deck starts from. */
export function blankFile(kind) {
  const ext = NEW_KINDS[kind];
  return {
    ext,
    mime: mimeOf(ext),
    data: fs.readFileSync(new URL(`./blank/new.${ext}`, import.meta.url)),
  };
}
