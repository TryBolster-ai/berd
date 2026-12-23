import { pageSchema, pageToMarkdown } from "@hq-shared/page/format.mjs";
import { yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";
import type * as Y from "yjs";
import type { HqFile } from "../../../types";
import { tellNotSaved } from "../../saveState";

/** The page as it is on their screen, or null when this version of HQ does not know
    something in it. */
function wordsIn(doc: Y.Doc) {
  try {
    const page = yXmlFragmentToProseMirrorRootNode(
      doc.getXmlFragment("default"),
      pageSchema,
    );
    return new Blob([pageToMarkdown(page.toJSON())], { type: "text/markdown" });
  } catch {
    return null;
  }
}

/**
 * HQ takes nothing more from this person, because the page is gone or not theirs to
 * change any more, and they wrote in it since. They can still take it with them. Their
 * words used to be deleted from this device without telling them.
 */
export const offerWords = (
  file: Pick<HqFile, "kind" | "title" | "ext">,
  doc: Y.Doc,
  err: Error,
) => tellNotSaved(file, wordsIn(doc), err);
