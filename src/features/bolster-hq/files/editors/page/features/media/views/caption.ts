import type { Editor } from "@tiptap/core";
import type { ViewTools } from "../../inline/common/nodeView";
import { fitHeight } from "../../inline/common/fitHeight";
import { caretAfter, mergeText } from "../../inline/common/mergeText";
import { el } from "../../inline/common/nodeView";

const SAVE_AFTER_MS = 500;

const asSaved = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();

/**
 * The words below a picture. They are a setting of the picture and not text of the
 * page, so they are typed in a field. When two people type there at once, both keep
 * what they typed. Who only has the caret in it saves nothing, where it used to write
 * the old words over what someone else had just written.
 */
export function captionField(tools: ViewTools) {
  const field = el("textarea", "b-caption");
  field.rows = 1;
  field.placeholder = "Write a caption";
  field.setAttribute("aria-label", "Caption");
  field.readOnly = tools.page.readOnly;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isAsked = false;
  /** The words they began with. Null while there is nothing to save. */
  let base: string | null = null;

  const now = () => String(tools.node().attrs.title ?? "");
  const show = () => {
    field.hidden = !now() && !isAsked;
    // Compared as saved, or the space they just typed would go away.
    if (base !== null || asSaved(field.value) === now()) return;
    const caret = caretAfter(field.value, now(), field.selectionStart);
    field.value = now();
    // Only then, because in Safari this takes the focus.
    if (document.activeElement === field) field.setSelectionRange(caret, caret);
  };
  const save = () => {
    clearTimeout(timer);
    if (base === null) return;
    const words = mergeText(base, asSaved(field.value), now());
    base = null;
    if (words === now()) show();
    else tools.change({ title: words || null });
  };
  field.addEventListener("input", () => {
    base ??= now();
    fitHeight(field);
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_AFTER_MS);
  });
  field.addEventListener("blur", () => {
    save();
    isAsked = false;
    show();
  });
  field.addEventListener("keydown", (e) => {
    // The code is how Safari says that a Japanese or Chinese word is not finished.
    if (
      e.isComposing ||
      e.keyCode === 229 ||
      (e.key !== "Enter" && e.key !== "Escape")
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    save();
    leave(tools, e.key === "Enter");
  });
  return {
    dom: field,
    draw() {
      show();
      requestAnimationFrame(() => fitHeight(field));
    },
    ask() {
      isAsked = true;
      show();
      field.focus();
    },
    destroy: () => clearTimeout(timer),
  };
}

/** Back to the page: on to the next line, or to the picture itself. */
function leave({ editor, at, node }: ViewTools, isDone: boolean) {
  const pos = at();
  if (pos === undefined) return;
  const chain = editor.chain().focus();
  if (isDone) goAfter(editor, pos + node().nodeSize);
  else chain.setNodeSelection(pos).run();
}

/** A new line, unless an empty one is there already. */
function goAfter(editor: Editor, pos: number) {
  const next = editor.state.doc.resolve(pos).nodeAfter;
  const chain = editor.chain().focus();
  if (next?.type.name === "paragraph" && next.content.size === 0)
    chain.setTextSelection(pos + 1).run();
  else
    chain
      .insertContentAt(pos, { type: "paragraph" })
      .setTextSelection(pos + 1)
      .run();
}
