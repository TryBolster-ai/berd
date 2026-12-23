import type { Editor } from "@tiptap/core";
import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { BlockIcon } from "../looks/BlockIcon";
import { Popup, rectOfPlace } from "../Popup";
import type { SlashMenu as Menu } from "./menu";

const LIST = "b-slash";
/** High enough for a few groups. A list that gets shorter stays on its side. */
const ROOM = 340;

/** The list below the "/". The caret stays in the text, which has the keys. */
export function SlashMenu({ editor, menu }: { editor: Editor; menu: Menu }) {
  const { from, lines, active } = useStore(menu.store);
  const list = useRef<HTMLDivElement>(null);
  const isOpen = from !== null && lines.length > 0;

  useEffect(() => {
    const { dom } = editor.view;
    if (isOpen) dom.setAttribute("aria-activedescendant", `${LIST}-${active}`);
    else dom.removeAttribute("aria-activedescendant");
    const el = list.current?.querySelector(`[id="${LIST}-${active}"]`);
    // The first line comes with the name of its group.
    if (active === 0) list.current?.parentElement?.scrollTo?.({ top: 0 });
    else el?.scrollIntoView?.({ block: "nearest" });
  }, [editor, isOpen, active]);

  if (!isOpen) return null;
  return (
    <Popup
      editor={editor}
      anchor={() => rectOfPlace(editor, from)}
      onClose={menu.close}
      className="b-card b-scroll b-block-menu"
      room={ROOM}
    >
      <div ref={list} id={LIST} role="listbox" aria-label="Add to the page">
        {lines.map((line, i) => (
          <div key={line.key} role="presentation">
            {line.section !== lines[i - 1]?.section && (
              <div className="b-eyebrow px-2 pt-2 pb-1">{line.section}</div>
            )}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: the text has the keys */}
            {/* biome-ignore lint/a11y/useFocusableInteractive: the text has the focus */}
            <div
              id={`${LIST}-${i}`}
              role="option"
              aria-selected={i === active}
              className="b-suggestion"
              onMouseMove={() => i !== active && menu.setActive(i)}
              onClick={() => menu.choose(line)}
            >
              <BlockIcon name={line.key} icon={line.icon} tint={line.tint} />
              <span className="shrink-0 font-medium">{line.label}</span>
              <span className="b-block-menu-detail">{line.detail}</span>
              {line.typed && <kbd>{line.typed}</kbd>}
            </div>
          </div>
        ))}
      </div>
    </Popup>
  );
}
