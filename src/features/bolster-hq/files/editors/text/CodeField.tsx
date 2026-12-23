import { type CSSProperties, type KeyboardEvent, useMemo, useRef } from "react";
import { isMod } from "../useShortcuts";
import { CodeLines } from "./CodeLines";
import { widestLine } from "./columns";
import { indentOf } from "./editing";
import { editFor } from "./keys";
import type { Mark } from "./marks";
import type { useReveal } from "./useReveal";
import type { TextField } from "./useTextField";

const SPARE = 24;

/** The text with its numbers and colours, and the field over it that people type
    in. They scroll as one, so they can never be apart. */
export function CodeField({
  field,
  text,
  label,
  ext,
  dark,
  wrap,
  readOnly,
  marks,
  view: { scroller, list },
}: {
  field: TextField;
  text: string;
  label: string;
  ext: string;
  dark: boolean;
  wrap: boolean;
  readOnly: boolean;
  marks: Mark[];
  view: ReturnType<typeof useReveal>;
}) {
  const lines = useMemo(() => text.split("\n"), [text]);
  const unit = useMemo(() => indentOf(text, ext), [text, ext]);
  const tabSize = unit === "\t" ? 4 : unit.length;
  const widest = useMemo(
    () => (wrap ? 0 : widestLine(lines, tabSize)),
    [lines, tabSize, wrap],
  );
  /** After Escape, Tab goes to the next control as it does everywhere else. Someone
      without a mouse could not get out of the text otherwise. */
  const leaving = useRef(false);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") leaving.current = true;
    if (e.key === "Shift" || e.key === "Escape") return;
    const leave = leaving.current && e.key === "Tab";
    leaving.current = false;
    // Letters of Chinese or Japanese that are not finished yet need these keys.
    if (leave || readOnly || e.nativeEvent.isComposing) return;
    const { key, shiftKey, altKey } = e;
    const edit = editFor(
      { key, shiftKey, altKey, mod: isMod(e) },
      field.latest.current,
      field.now(),
      unit,
    );
    if (!edit) return;
    e.preventDefault();
    field.apply(edit);
  };

  const digits = Math.max(String(lines.length).length, 2);
  const shared: CSSProperties = {
    paddingLeft: "var(--gutter)",
    paddingRight: SPARE,
    paddingBlock: 12,
    whiteSpace: wrap ? "pre-wrap" : "pre",
    overflowWrap: "break-word",
    tabSize,
  };
  const box = {
    "--gutter": `calc(${digits}ch + 2.25rem)`,
    minWidth: wrap
      ? undefined
      : `calc(var(--gutter) + ${widest + 1}ch + ${SPARE}px)`,
    font: "13px / 20px var(--b-font-mono)",
    fontVariantLigatures: "none",
    color: "var(--b-pitch)",
  } as CSSProperties;

  return (
    <div ref={scroller} className="flex-1 min-h-0 overflow-auto b-scroll">
      <div className="relative min-h-full" style={box}>
        <div style={shared}>
          <CodeLines
            lines={lines}
            size={text.length}
            ext={ext}
            dark={dark}
            marks={marks}
            wrap={wrap}
            scroller={scroller}
            list={list}
          />
        </div>
        <textarea
          ref={field.attach}
          readOnly={readOnly}
          onInput={field.typed}
          onSelect={field.selected}
          onKeyDown={onKeyDown}
          aria-label={label}
          aria-description={
            readOnly ? undefined : "Press Escape and then Tab to leave the text"
          }
          placeholder={readOnly ? "This file is empty" : "Start writing"}
          spellCheck={ext === "txt"}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          className="focus-override absolute inset-0 w-full h-full m-0 border-0 resize-none overflow-hidden outline-none bg-transparent placeholder:text-(--b-pitch-500) selection:bg-(--b-focus-glow) selection:text-transparent"
          style={{
            ...shared,
            font: "inherit",
            color: "transparent",
            caretColor: "var(--b-pitch)",
          }}
        />
      </div>
    </div>
  );
}
