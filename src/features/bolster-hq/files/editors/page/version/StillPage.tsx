import { pageExtensions } from "@hq-shared/page/extensions.mjs";
import type { Extensions, JSONContent } from "@tiptap/core";
import { AllSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import type { HqFile } from "../../../types";
import { fileOf } from "../../../useFiles";
import { FEATURES } from "../features";
import type { OpenPage } from "../features/types";

/** Everything that decides how a page looks, for someone who may only read. Nothing is
    shared with others here, so it has no Yjs in it. */
function stillExtensions(page: OpenPage): Extensions {
  const blocks = pageExtensions({ ids: { updateDocument: false } }).map(
    (extension) =>
      FEATURES.reduce(
        (made, feature) => feature.extend?.[made.name]?.(made, page) ?? made,
        extension,
      ),
  );
  return [
    ...blocks,
    ...FEATURES.flatMap((feature) => feature.extensions?.(page) ?? []),
  ];
}

/**
 * A page, or a piece of one, that is only looked at: an earlier version, or what an
 * agent proposes. Blocks look as they do in the page itself.
 */
export function StillPage({
  file,
  doc,
  label,
}: {
  file: HqFile;
  doc: JSONContent;
  label: string;
}) {
  // Made once, and not for every word that is written or a new name of the file.
  const [extensions] = useState(() =>
    stillExtensions({
      id: file.id,
      readOnly: true,
      file: () => fileOf(file.id) ?? file,
    }),
  );
  const editor = useEditor({
    extensions,
    content: doc,
    editable: false,
    editorProps: {
      attributes: { class: "b-page", role: "document", "aria-label": label },
    },
  });
  const shown = useRef(doc);
  useEffect(() => {
    // What is written while one looks, such as an answer.
    if (shown.current !== doc)
      editor.commands.setContent(doc, { emitUpdate: false });
    shown.current = doc;
    // An editor always has a selection, and a picture or formula would look chosen.
    const { tr } = editor.state;
    editor.view.dispatch(tr.setSelection(new AllSelection(tr.doc)));
  }, [editor, doc]);
  return <EditorContent editor={editor} />;
}
