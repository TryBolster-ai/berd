import type { Editor } from "@tiptap/core";
import type { FaIconName } from "@/features/bolster-hq/components/FaIcon";
import type { MenuEntry } from "@/features/bolster-hq/files/ui/Menu";
import { KINDS, kindOf } from "../../blocks/model/kinds";
import { editLink } from "../links/linkState";

export interface MarkTool {
  mark: string;
  label: string;
  icon: FaIconName;
  keys: string;
  run: (editor: Editor) => void;
}

const toggle = (mark: string) => (editor: Editor) =>
  void editor.chain().focus().toggleMark(mark).run();

export const MARK_TOOLS: MarkTool[] = [
  ["bold", "Bold", "bold", "Mod+B"],
  ["italic", "Italic", "italic", "Mod+I"],
  ["underline", "Underline", "underline", "Mod+U"],
  ["strike", "Strikethrough", "strikethrough", "Mod+Shift+S"],
  ["code", "Code", "code", "Mod+E"],
].map(([mark, label, icon, keys]) => ({
  mark,
  label,
  icon: icon as FaIconName,
  keys,
  run: toggle(mark),
}));

export const openLink = (editor: Editor) => void editLink(editor);

/** The kind of block the selected text is in. Null when there are several kinds. */
export function currentKind(editor: Editor) {
  const { $from, to } = editor.state.selection;
  const kindAt = (depth: number) =>
    kindOf($from.node(depth), depth > 0 ? $from.node(depth - 1) : null);
  if (to > $from.end()) return null;
  // The paragraph in a list item or a toggle is only its line.
  const outer = $from.depth > 1 ? kindAt($from.depth - 1) : null;
  const isLine = $from.depth > 1 && $from.index($from.depth - 1) === 0;
  return (isLine && outer) || kindAt($from.depth);
}

export const turnEntries = (editor: Editor): MenuEntry[] => {
  const now = currentKind(editor);
  return KINDS.map(({ key, label, icon }) => ({
    label,
    icon,
    checked: key === now,
    onSelect: () => editor.chain().focus().turnInto(key).run(),
  }));
};

/** Takes every look off the selected text. Links and comments stay, as they are about
    what the words mean. */
export function clearLooks(editor: Editor) {
  const chain = editor.chain().focus();
  for (const mark of [...MARK_TOOLS.map((t) => t.mark), "tint", "highlight"])
    chain.unsetMark(mark);
  chain.run();
}

const align = (editor: Editor, where: string) =>
  editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const { from, to } = state.selection;
      state.doc.nodesBetween(from, to, (node, pos) => {
        // Left is what text is without it.
        if (node.type.spec.attrs?.textAlign)
          tr.setNodeAttribute(
            pos,
            "textAlign",
            where === "left" ? null : where,
          );
      });
      return true;
    })
    .run();

export function moreEntries(editor: Editor): MenuEntry[] {
  const isAligned = (where: string) => editor.isActive({ textAlign: where });
  const isOther = isAligned("center") || isAligned("right");
  return [
    {
      label: "Clear formatting",
      icon: "textFormat",
      onSelect: () => clearLooks(editor),
    },
    "line",
    {
      label: "Align left",
      icon: "alignLeft",
      checked: !isOther,
      onSelect: () => align(editor, "left"),
    },
    {
      label: "Align center",
      icon: "alignCenter",
      checked: isAligned("center"),
      onSelect: () => align(editor, "center"),
    },
    {
      label: "Align right",
      icon: "alignRight",
      checked: isAligned("right"),
      onSelect: () => align(editor, "right"),
    },
  ];
}
