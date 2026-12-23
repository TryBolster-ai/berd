import { pageExtensions } from "@hq-shared/page/extensions.mjs";
import type { Extensions } from "@tiptap/core";
import { Collaboration, isChangeOrigin } from "@tiptap/extension-collaboration";
import type * as Y from "yjs";
import { Carets } from "./carets";
import { FEATURES } from "./features";
import type { OpenPage } from "./features/types";
import { OwnUndo } from "./sync/ownUndo";

/** The shared list of what a page can hold, with what each feature adds to it. */
export function editorExtensions(page: OpenPage, doc: Y.Doc): Extensions {
  const blocks = pageExtensions({
    ids: {
      // Whoever wrote a block gives it its id. Doing it for others as well would give
      // the block two.
      filterTransaction: (tr: Parameters<typeof isChangeOrigin>[0]) =>
        !isChangeOrigin(tr),
      // Opening a page is not changing it.
      updateDocument: !page.readOnly,
    },
  }).map((extension) =>
    FEATURES.reduce(
      (made, feature) => feature.extend?.[made.name]?.(made, page) ?? made,
      extension,
    ),
  );
  return [
    ...blocks,
    Collaboration.configure({
      document: doc,
      yUndoOptions: { undoManager: new OwnUndo(doc) },
    }),
    Carets,
    ...FEATURES.flatMap((feature) => feature.extensions?.(page) ?? []),
  ];
}
