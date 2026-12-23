import { useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../components/FaIcon";
import type { HqFile } from "../../types";
import {
  type Column,
  FormulaError,
  FUNCTIONS,
  SPECIAL,
  toKept,
  toShown,
  treeOf,
  type World,
} from "../model";
import { databaseActions } from "../store/actions";
import { TYPES } from "../ui/icons";

/** What is wrong with a formula, or null. */
function problemOf(text: string, columns: Column[]): string | null {
  if (!text.trim()) return null;
  try {
    return treeOf(toKept(text, columns)).problem ?? null;
  } catch (err) {
    if (err instanceof FormulaError) return err.message;
    throw err;
  }
}

/** Writes a formula with the names of columns, and shows what it comes to in the first
    row. Saved when it is right: one with a mistake in it would fill the column with
    warnings for everyone. */
export function FormulaEditor({
  databaseId,
  column,
  world,
}: {
  databaseId: string;
  column: Column;
  world: World<HqFile>;
}) {
  const { columns, rows } = world.databases.get(databaseId) ?? {
    columns: [],
    rows: [],
  };
  const others = columns.filter((c) => c.id !== column.id);
  const kept = column.formula ?? "";
  const [text, setText] = useState(() => toShown(kept, columns));
  const box = useRef<HTMLTextAreaElement>(null);
  const problem = problemOf(text, others);
  const word = /[a-z]*$/i.exec(text.slice(0, box.current?.selectionStart))?.[0];

  const save = () => {
    if (problem) return;
    const formula = toKept(text, others);
    if (formula !== kept)
      void databaseActions.change(databaseId, {
        do: "column.change",
        id: column.id,
        set: { formula },
      });
  };
  const insert = (piece: string, inside = 0) => {
    const el = box.current;
    if (!el) return;
    const [from, to] = [el.selectionStart, el.selectionEnd];
    setText(text.slice(0, from) + piece + text.slice(to));
    // After React has put the text in the field.
    requestAnimationFrame(() => {
      el.focus();
      const at = from + piece.length - inside;
      el.setSelectionRange(at, at);
    });
  };

  const sample = rows[0];
  const preview =
    sample && !problem && text.trim()
      ? world.text(sample, {
          ...column,
          id: `${column.id}:${text}`,
          formula: toKept(text, others),
        })
      : "";
  const names = Object.entries({ ...SPECIAL, ...FUNCTIONS })
    .map(([name, about]) => ({ name, example: about.example ?? "" }))
    .filter((f) => !word || f.name.toLowerCase().startsWith(word.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="p-2">
      <textarea
        ref={box}
        aria-label="Formula"
        spellCheck={false}
        rows={3}
        placeholder={'prop("Price") * 1.2'}
        className="b-input w-full resize-y px-2 py-1.5 font-mono text-xs leading-relaxed"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
          }
        }}
      />
      <p
        role="status"
        className={cn("min-h-5 px-1 py-1 text-xs", !problem && "b-db-quiet")}
        style={problem ? { color: "var(--b-danger-ink)" } : undefined}
      >
        {problem ??
          (sample && text.trim()
            ? `In the first row: ${preview || "nothing"}`
            : "Enter saves it")}
      </p>
      <div className="max-h-52 overflow-y-auto b-scroll">
        <p className="b-db-quiet px-2 pt-1 pb-0.5 text-xs">Columns</p>
        {others.map((c) => (
          <Piece
            key={c.id}
            onPick={() => insert(`prop("${c.name.replace(/"/g, '\\"')}")`)}
          >
            <FaIcon name={TYPES[c.type].icon} className="h-3.5 w-3.5" />
            <span className="truncate">{c.name}</span>
          </Piece>
        ))}
        <p className="b-db-quiet px-2 pt-2 pb-0.5 text-xs">Functions</p>
        {names.map((f) => (
          <Piece
            key={f.name}
            onPick={() => insert(`${f.name.slice(word?.length ?? 0)}()`, 1)}
          >
            <span className="shrink-0 font-mono text-xs">{f.name}</span>
            <span className="b-db-quiet min-w-0 truncate font-mono text-[11px]">
              {f.example}
            </span>
          </Piece>
        ))}
      </div>
    </div>
  );
}

function Piece({
  onPick,
  children,
}: {
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="b-db-line w-full"
      // The field keeps its place, and does not save half a formula.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
    >
      {children}
    </button>
  );
}
