import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { DropMenu } from "@/features/bolster-hq/files/ui/Menu";
import type { OpenPage } from "../../types";
import { blockById, blockEl } from "../../inline/common/blocks";
import { openPicture } from "../state";
import { ALIGNS, caption, MEDIA, mediaEntries, setAlign } from "./entries";
import { downloadBlock } from "./files";
import "./actions.css";

const SELECTOR = MEDIA.map((type) => `[data-type="${type}"]`).join(", ");
/** Below this only the menu fits on it. */
const NARROW = 260;
const MARGIN = 6;
const BAR_HEIGHT = 34;

/** The media block a mouse is on, or else the one that is selected. */
function useMediaBlock(
  editor: Editor,
  bar: React.RefObject<HTMLElement | null>,
) {
  const [hovered, setHovered] = useState<string | null>(null);
  const selected = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { selection } = e.state;
      return selection instanceof NodeSelection &&
        MEDIA.includes(selection.node.type.name)
        ? String(selection.node.attrs.blockId ?? "") || null
        : null;
    },
  });
  useEffect(() => {
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons !== 0) return;
      const target = e.target as Element;
      // The menu it opened is outside the page.
      if (
        bar.current?.contains(target) ||
        target.closest("[data-radix-popper-content-wrapper]")
      )
        return;
      const block = editor.view.dom.contains(target)
        ? target.closest<HTMLElement>(SELECTOR)
        : null;
      setHovered(block?.dataset.blockid ?? null);
    };
    document.addEventListener("pointerover", onOver);
    return () => document.removeEventListener("pointerover", onOver);
  }, [editor, bar]);
  return hovered ?? selected;
}

/** Buttons in the corner of a picture, a file or a card of a website. */
export function MediaBar({ editor, page }: { editor: Editor; page: OpenPage }) {
  const bar = useRef<HTMLDivElement>(null);
  const id = useMediaBlock(editor, bar);
  // Also drawn again when the block itself changes, for the marks in its menus.
  const node = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      id ? (blockById(e.state.doc, id)?.node ?? null) : null,
    equalityFn: (a, b) => a === b,
  });
  const [at, setAt] = useState<{
    right: number;
    top: number;
    width: number;
  } | null>(null);

  useLayoutEffect(() => {
    const block = id ? blockEl(editor, id) : null;
    const box = editor.view.dom.closest(".b-page-sheet .relative, .relative");
    const place = () => {
      if (!block?.isConnected || !box) return setAt(null);
      // A picture is often narrower than its line.
      const seen = (
        block.querySelector(".b-page-picture-frame") ?? block
      ).getBoundingClientRect();
      const around = box.getBoundingClientRect();
      const next = {
        right: Math.round(around.right - seen.right),
        // In the middle of a single line, and else in the corner.
        top: Math.round(
          seen.top -
            around.top +
            Math.min(MARGIN, (seen.height - BAR_HEIGHT) / 2),
        ),
        width: seen.width,
      };
      setAt((now) =>
        now &&
        now.right === next.right &&
        now.top === next.top &&
        now.width === next.width
          ? now
          : next,
      );
    };
    place();
    if (!block) return;
    const watch = new ResizeObserver(place);
    watch.observe(block);
    if (block.firstElementChild) watch.observe(block.firstElementChild);
    editor.on("transaction", place);
    return () => {
      watch.disconnect();
      editor.off("transaction", place);
    };
  }, [editor, id]);

  if (!id || !node || !at) return null;
  const here = { editor, page, id, node };
  const isPicture = node.type.name === "image";
  const align = ALIGNS.find((a) => a.align === (node.attrs.align ?? "center"));
  const button = (icon: FaIconName, label: string, onClick?: () => void) => (
    <button
      type="button"
      className="b-tool"
      aria-label={label}
      title={label}
      onMouseDown={(e) => onClick && e.preventDefault()}
      onClick={onClick}
    >
      <FaIcon name={icon} className="h-3.5 w-3.5" />
    </button>
  );
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={isPicture ? "Picture" : "Block"}
      className="b-card b-media-bar"
      style={{ right: at.right + MARGIN, top: at.top }}
    >
      {isPicture && at.width >= NARROW && (
        <>
          {editor.isEditable && (
            <>
              <DropMenu
                entries={ALIGNS.map((a) => ({
                  label: a.label,
                  icon: a.icon,
                  checked: a === align,
                  onSelect: () => setAlign(here, a.align),
                }))}
              >
                {button(align?.icon ?? "alignCenter", "Align")}
              </DropMenu>
              {button("message", "Caption", () => caption(here))}
            </>
          )}
          {button("expand", "Full screen", () => openPicture(editor, id))}
          {button("download", "Download", () => void downloadBlock(node))}
        </>
      )}
      <DropMenu entries={mediaEntries(here)}>
        {button("ellipsis", "More")}
      </DropMenu>
    </div>
  );
}
