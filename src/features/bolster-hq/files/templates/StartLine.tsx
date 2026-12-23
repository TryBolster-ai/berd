import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useEffect, useRef } from "react";
import { openDialog } from "../drive/dialogs";
import { templateOf } from "../drive/tree";
import {
  pickMode,
  useModes,
} from "../editors/page/features/together/suggesting/mode";
import type { OpenPage } from "../editors/page/features/types";
import { type HqFile, titleOf } from "../types";
import { OwnIcon } from "../ui/OwnIcon";
import { useFiles } from "../useFiles";
import { fillFrom } from "./actions";
import { useTemplates } from "./useTemplates";
import "./start.css";

/** By name. The rest are behind "All templates". */
const MOST = 3;

const isBlank = ({ doc }: Editor["state"]) =>
  doc.childCount === 1 &&
  doc.firstChild?.type.name === "paragraph" &&
  doc.firstChild.content.size === 0;

/**
 * Offers a few templates under the first line of an empty page, for whoever made one and
 * then thinks of a template. Gone with the first letter they type.
 *
 * Not in a template itself, and not in the row of a database, which has templates of its
 * own. Only for someone who writes in the page: a template cannot be suggested.
 */
export function StartLine({
  file,
  editor,
  page,
}: {
  file: HqFile;
  editor: Editor;
  page: OpenPage;
}) {
  const writes = useModes((s) => pickMode(page, s[file.id]) === "editing");
  const blank = useEditorState({
    editor,
    selector: ({ editor: now }) => isBlank(now.state),
  });
  const isPlain = useFiles(
    ({ files }) =>
      !templateOf(files, file) &&
      files[file.parentId ?? ""]?.kind !== "database",
  );
  return writes && blank && isPlain ? (
    <Offers file={file} editor={editor} />
  ) : null;
}

/** Tab goes on to the offers from the empty line, where it has nothing to move. It stays
    in a page otherwise, and nobody could come here without a mouse. */
function useTabTo(editor: Editor) {
  const line = useRef<HTMLElement>(null);
  useEffect(() => {
    const page = editor.view.dom;
    const onKey = (e: KeyboardEvent) => {
      const first = line.current?.querySelector("button");
      if (e.key !== "Tab" || e.shiftKey || !first) return;
      e.preventDefault();
      first.focus();
    };
    // Before the keys of the page itself.
    page.addEventListener("keydown", onKey, { capture: true });
    return () => page.removeEventListener("keydown", onKey, { capture: true });
  }, [editor]);
  return line;
}

function Offers({ file, editor }: { file: HqFile; editor: Editor }) {
  const { own, ready } = useTemplates({ onlyPages: true });
  const line = useTabTo(editor);
  const few = [
    ...own.map((f) => ({ id: f.id, icon: f.icon, title: titleOf(f) })),
    ...(ready ?? []),
  ].slice(0, MOST);
  if (few.length === 0) return null;
  const pick = async (id: string, title: string) => {
    await fillFrom(file, id, title);
    // The button that had the keyboard is gone.
    if (document.activeElement === document.body)
      editor.commands.focus("start", { scrollIntoView: false });
  };
  return (
    <section ref={line} className="b-start" aria-label="Start from a template">
      <span>Or start from</span>
      {few.map(({ id, icon, title }) => (
        <button
          key={id}
          type="button"
          // The caret stays where they were about to write.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void pick(id, title)}
        >
          {icon && (
            <span aria-hidden="true">
              <OwnIcon icon={icon} />
            </span>
          )}
          <span className="truncate">{title}</span>
        </button>
      ))}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => openDialog({ kind: "templates", fills: file })}
      >
        All templates
      </button>
    </section>
  );
}
