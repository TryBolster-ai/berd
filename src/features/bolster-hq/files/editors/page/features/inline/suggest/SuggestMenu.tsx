import type { Editor } from "@tiptap/core";
import { useEffect, useRef } from "react";
import { Floating, rectOfText } from "../common/Floating";
import { LIST_ID, pick, useSuggestions } from "./suggest";

/** The list below what is being typed. The caret stays in the text and has the keys. */
export function SuggestMenu({ editor }: { editor: Editor }) {
  const { items, active, label, from, close, setActive } =
    useSuggestions(editor);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current
      ?.querySelector(`[id="${LIST_ID}-${active}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
    const { dom } = editor.view;
    if (active >= 0 && items.length)
      dom.setAttribute("aria-activedescendant", `${LIST_ID}-${active}`);
    else dom.removeAttribute("aria-activedescendant");
  }, [editor, active, items]);

  if (items.length === 0) return null;
  return (
    <Floating
      editor={editor}
      anchor={() => {
        const at = from();
        return at === null ? null : rectOfText(editor, at);
      }}
      onClose={close}
      className="b-suggest-menu"
      room={300}
    >
      <div ref={root} id={LIST_ID} role="listbox" aria-label={label}>
        {items.map((item, i) => (
          <div key={item.key} role="presentation">
            {item.group !== items[i - 1]?.group && (
              <div className="b-eyebrow px-2 pt-2 pb-1">{item.group}</div>
            )}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: the text has the keys */}
            {/* biome-ignore lint/a11y/useFocusableInteractive: the text has the focus */}
            <div
              id={`${LIST_ID}-${i}`}
              role="option"
              aria-selected={i === active}
              className="b-suggestion"
              onMouseMove={() => i !== active && setActive(i)}
              // Before the click, or the text would lose the focus.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(editor, i)}
            >
              {item.icon}
              <span className="font-medium shrink-0 max-w-[65%] truncate">
                {item.label}
              </span>
              {item.detail && (
                <span
                  className="truncate text-xs"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  {item.detail}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </Floating>
  );
}
