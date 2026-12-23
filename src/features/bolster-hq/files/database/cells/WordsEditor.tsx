import { useLayoutEffect, useRef, useState } from "react";
import { isComposing } from "../../../chat/composing";
import { type CellValue, type Column, readNumber } from "../model";
import type { CellEditorProps } from "./types";

const PROBLEMS: Partial<Record<Column["type"], string>> = {
  number: "That is not a number",
};

/** What someone sees when they change a cell: a price without its sign, and all the
    decimals. */
const asTyped = (column: Column, value: CellValue) => {
  if (value === null) return "";
  if (column.type !== "number" || typeof value !== "number")
    return String(value);
  return column.format === "percent"
    ? `${Number((value * 100).toPrecision(15))}%`
    : String(value);
};

/** Undefined when it cannot be read. */
function read(column: Column, text: string): CellValue | undefined {
  const words = column.type === "text" ? text : text.trim();
  if (!words) return null;
  if (column.type !== "number") return words;
  // 45 in a column of percents is 45%.
  const typed =
    column.format === "percent" && !/%/.test(words) ? `${words}%` : words;
  return readNumber(typed) ?? undefined;
}

/** For everything that is typed. Enter saves and goes on below, Tab beside it, and
    Escape leaves it as it was. */
export function WordsEditor({
  column,
  value,
  start,
  isOver,
  onSave,
  onClose,
}: CellEditorProps) {
  // What was there when they started. Someone else may change the cell meanwhile, and
  // whoever types nothing leaves it as that person made it.
  const [before] = useState(() => asTyped(column, value));
  const [text, setText] = useState(start ?? before);
  const [wrong, setWrong] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    // Whoever opened it by typing goes on behind the letter.
    if (start === undefined && column.type !== "text") el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [start, column.type]);

  /** False when it cannot be read, and then nothing is lost yet. */
  const save = () => {
    if (text === before) return true;
    const next = read(column, text);
    if (next === undefined) {
      setWrong(true);
      return false;
    }
    onSave(next);
    return true;
  };
  const leave = (then: "down" | "right" | "left" | null) => {
    if (save()) onClose(then);
  };

  return (
    <div>
      <textarea
        ref={box}
        rows={1}
        aria-label={column.name}
        aria-invalid={wrong}
        inputMode={column.type === "number" ? "decimal" : undefined}
        className="b-db-field"
        value={text}
        onChange={(e) => {
          setWrong(false);
          setText(
            column.type === "text"
              ? e.target.value
              : e.target.value.replace(/\n/g, " "),
          );
        }}
        onBlur={() => !isOver.current && save()}
        onKeyDown={(e) => {
          if (isComposing(e)) return;
          if (e.key === "Enter" && !(e.shiftKey && column.type === "text")) {
            e.preventDefault();
            leave("down");
          } else if (e.key === "Tab") {
            e.preventDefault();
            leave(e.shiftKey ? "left" : "right");
          }
        }}
      />
      {wrong && (
        <p
          role="alert"
          className="px-2 pb-1.5 text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {PROBLEMS[column.type]}
        </p>
      )}
    </div>
  );
}
