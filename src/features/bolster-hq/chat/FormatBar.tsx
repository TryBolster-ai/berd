import { type Editor, useEditorState } from "@tiptap/react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../components/FaIcon";

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iP(hone|ad)/.test(navigator.platform);
const keys = (mac: string, other: string) => (isMac ? mac : other);

/** A small button that leaves the text box focused and its selection in place. */
export function ToolButton({
  icon,
  label,
  shortcut,
  active,
  onClick,
  ...rest
}: {
  icon: FaIconName;
  label: string;
  shortcut?: string;
  active?: boolean;
  onClick: () => void;
  "aria-expanded"?: boolean;
  "data-opens-emoji"?: boolean;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      aria-pressed={active}
      className={cn("b-tool", active && "b-tool-active")}
      {...rest}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );
}

export const ToolDivider = () => <span className="b-tool-divider" />;

/** Formatting, showing what applies where the cursor is. */
export function FormatBar({
  editor,
  onLink,
}: {
  editor: Editor;
  onLink: () => void;
}) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      link: e.isActive("link"),
      ordered: e.isActive("orderedList"),
      bullet: e.isActive("bulletList"),
      quote: e.isActive("blockquote"),
      code: e.isActive("code"),
      codeBlock: e.isActive("codeBlock"),
    }),
  });
  const run = () => editor.chain().focus();
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="flex items-center gap-0.5 px-1.5 pt-1.5 overflow-x-auto b-no-scrollbar"
    >
      <ToolButton
        icon="bold"
        label="Bold"
        shortcut={keys("⌘B", "Ctrl+B")}
        active={on.bold}
        onClick={() => run().toggleBold().run()}
      />
      <ToolButton
        icon="italic"
        label="Italic"
        shortcut={keys("⌘I", "Ctrl+I")}
        active={on.italic}
        onClick={() => run().toggleItalic().run()}
      />
      <ToolButton
        icon="strikethrough"
        label="Strikethrough"
        shortcut={keys("⌘⇧X", "Ctrl+Shift+X")}
        active={on.strike}
        onClick={() => run().toggleStrike().run()}
      />
      <ToolDivider />
      <ToolButton
        icon="link"
        label="Link"
        shortcut={keys("⌘⇧U", "Ctrl+Shift+U")}
        active={on.link}
        onClick={onLink}
      />
      <ToolDivider />
      <ToolButton
        icon="listOrdered"
        label="Numbered list"
        shortcut={keys("⌘⇧7", "Ctrl+Shift+7")}
        active={on.ordered}
        onClick={() => run().toggleOrderedList().run()}
      />
      <ToolButton
        icon="listBullet"
        label="Bulleted list"
        shortcut={keys("⌘⇧8", "Ctrl+Shift+8")}
        active={on.bullet}
        onClick={() => run().toggleBulletList().run()}
      />
      <ToolButton
        icon="quote"
        label="Quote"
        shortcut={keys("⌘⇧9", "Ctrl+Shift+9")}
        active={on.quote}
        onClick={() => run().toggleBlockquote().run()}
      />
      <ToolDivider />
      <ToolButton
        icon="code"
        label="Code"
        shortcut={keys("⌘⇧C", "Ctrl+Shift+C")}
        active={on.code}
        onClick={() => run().toggleCode().run()}
      />
      <ToolButton
        icon="codeBlock"
        label="Code block"
        shortcut={keys("⌥⇧⌘C", "Ctrl+Alt+Shift+C")}
        active={on.codeBlock}
        onClick={() => run().toggleCodeBlock().run()}
      />
    </div>
  );
}
