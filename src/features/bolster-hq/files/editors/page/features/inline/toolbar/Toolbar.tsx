import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { keyName } from "@/features/bolster-hq/files/drive/keyNames";
import { DropMenu } from "@/features/bolster-hq/files/ui/Menu";
import { cn } from "@/shared/lib/cn";
import { FEATURES } from "../..";
import { kindNamed } from "../../blocks/model/kinds";
import type { OpenPage } from "../../types";
import { ColorMenu } from "./ColorMenu";
import {
  currentKind,
  MARK_TOOLS,
  moreEntries,
  openLink,
  turnEntries,
} from "./tools";
import { useToolbar } from "./useToolbar";

interface ToolProps extends React.ComponentProps<"button"> {
  icon: FaIconName;
  label: string;
  keys?: string;
  isOn?: boolean;
}

/** The text keeps the focus, so that typing goes on where it was. */
const Tool = ({ icon, label, keys, isOn, className, ...rest }: ToolProps) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={isOn}
    title={keys ? `${label} (${keyName(keys)})` : label}
    className={cn("b-tool", isOn && "b-tool-active", className)}
    onMouseDown={(e) => e.preventDefault()}
    {...rest}
  >
    <FaIcon name={icon} className="h-3.5 w-3.5" />
  </button>
);

/** How much of the window a phone's keyboard covers. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const screen = window.visualViewport;
    if (!screen) return;
    const look = () =>
      setHeight(
        Math.max(0, window.innerHeight - screen.height - screen.offsetTop),
      );
    look();
    screen.addEventListener("resize", look);
    screen.addEventListener("scroll", look);
    return () => {
      screen.removeEventListener("resize", look);
      screen.removeEventListener("scroll", look);
    };
  }, []);
  return height;
}

/**
 * What can be done with the selected text, above it. On touch it is above the
 * keyboard, because the phone has a menu of its own next to the text.
 *
 * Alt+F10 goes into it from the text, the arrows move in it and Escape goes back.
 */
export function Toolbar({ editor, page }: { editor: Editor; page: OpenPage }) {
  const bar = useRef<HTMLDivElement>(null);
  const { isOpen, spot, close } = useToolbar(editor, bar);
  const keyboard = useKeyboardHeight();
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      marks: MARK_TOOLS.filter((t) => e.isActive(t.mark))
        .map((t) => t.mark)
        .join(),
      link: e.isActive("link"),
      code: e.isActive("codeBlock"),
      kind: currentKind(e),
      tint: (e.getAttributes("tint").color as string | undefined) ?? null,
    }),
  });

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "F10") {
        e.preventDefault();
        bar.current?.querySelector("button")?.focus();
      }
      if (e.key === "Escape" && !e.defaultPrevented) {
        const { activeElement: at } = document;
        const isHere =
          bar.current?.contains(at) || editor.view.dom.contains(at);
        if (!isHere) return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    // Before the text, where Escape means something else.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [isOpen, close, editor]);

  if (!isOpen) return null;
  const kind = on.kind ? kindNamed(on.kind) : undefined;
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Formatting"
      className="b-card b-page-tools b-no-scrollbar"
      data-placed={spot ? "" : undefined}
      // The place is for a mouse. On touch the styles put it elsewhere.
      style={
        {
          "--left": `${spot?.left ?? 0}px`,
          "--top": `${spot?.top ?? 0}px`,
          "--keyboard": `${keyboard}px`,
        } as React.CSSProperties
      }
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        const all = [...e.currentTarget.querySelectorAll("button")];
        const at = all.indexOf(document.activeElement as HTMLButtonElement);
        if (at < 0) return;
        e.preventDefault();
        all[(at + step + all.length) % all.length].focus();
      }}
    >
      {editor.isEditable && (
        <DropMenu entries={turnEntries(editor)} align="start">
          <button
            type="button"
            className="b-tool-wide"
            aria-label={`Turn into, now ${kind?.label ?? "several kinds"}`}
            title="Turn into"
            onMouseDown={(e) => e.preventDefault()}
          >
            {kind?.label ?? "Mixed"}
            <FaIcon name="chevronDown" className="h-2.5 w-2.5" />
          </button>
        </DropMenu>
      )}
      {editor.isEditable && !on.code && (
        <>
          <span className="b-tool-divider" />
          {MARK_TOOLS.map((tool) => (
            <Tool
              key={tool.mark}
              icon={tool.icon}
              label={tool.label}
              keys={tool.keys}
              isOn={on.marks.split(",").includes(tool.mark)}
              onClick={() => tool.run(editor)}
            />
          ))}
          <Tool
            icon="link"
            label="Link"
            keys="Mod+K"
            isOn={on.link}
            onClick={() => openLink(editor)}
          />
          <Tool
            icon="sigma"
            label="Formula"
            keys="Mod+Shift+E"
            onClick={() => editor.commands.putFormula()}
          />
          <ColorMenu editor={editor} current={on.tint}>
            <button
              type="button"
              className="b-tool"
              aria-label="Color"
              title={`Color (${keyName("Mod+Shift+H")} for the last one)`}
              onMouseDown={(e) => e.preventDefault()}
            >
              <span
                className="b-color-sample"
                data-color={on.tint ?? undefined}
              >
                A
              </span>
            </button>
          </ColorMenu>
          <DropMenu entries={moreEntries(editor)}>
            <Tool icon="ellipsis" label="More" />
          </DropMenu>
        </>
      )}
      <span className="b-page-tools-more">
        {FEATURES.map(({ Tools }, i) =>
          Tools ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes
            <Tools key={i} editor={editor} page={page} />
          ) : null,
        )}
      </span>
    </div>
  );
}
