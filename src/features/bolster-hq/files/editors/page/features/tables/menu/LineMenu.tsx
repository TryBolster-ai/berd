import type { Editor } from "@tiptap/core";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../../../../components/FaIcon";
import {
  BACK_TINTS,
  TEXT_TINTS,
  type TintChoice,
  tintStyle,
} from "../../blocks/model/tints";
import { setCells } from "../model/change";
import {
  type Axis,
  cellAt,
  hasHeaderColumn,
  hasHeaderRow,
} from "../model/grid";
import { changeTable } from "../step";
import { chosenLines, lineActions } from "./lineActions";
import { setHeader } from "./tableEntries";

/** The menu of a row's or a column's handle. */
export function LineMenu({
  editor,
  axis,
  onClose,
}: {
  editor: Editor;
  axis: Axis;
  onClose: () => void;
}) {
  const chosen = chosenLines(editor, axis);
  if (!chosen) return null;
  const { id, table, lines, rows, columns } = chosen;
  const first = cellAt(table, { row: rows.from, column: columns.from });
  const color: string | null = first?.attrs.tint ?? null;
  const isHeader = (axis === "row" ? hasHeaderRow : hasHeaderColumn)(table);
  const paint = (tint: string | null) => {
    const now = chosenLines(editor, axis);
    if (now?.id === id)
      changeTable(editor, id, (tr, at) =>
        setCells(tr, at, now.rows, now.columns, { tint }),
      );
    onClose();
  };
  const swatches = (choices: TintChoice[]) => (
    <div className="b-table-colors">
      {choices.map((c) => (
        <button
          key={c.color ?? "none"}
          type="button"
          title={c.label}
          aria-label={c.label}
          aria-pressed={c.color === color}
          className="b-table-color"
          style={tintStyle(c.color)}
          onClick={() => paint(c.color)}
        >
          {c.color?.endsWith("-bg") ? "" : "A"}
        </button>
      ))}
    </div>
  );
  return (
    <div className="w-64 p-1">
      {swatches(TEXT_TINTS)}
      {swatches(BACK_TINTS)}
      {lines.from === 0 && lines.to === 0 && (
        <button
          type="button"
          role="switch"
          aria-checked={isHeader}
          className="b-db-line w-full"
          onClick={() => setHeader(editor, id, axis, !isHeader)}
        >
          <FaIcon name="heading" className="h-3.5 w-3.5" />
          <span className="flex-1">
            {axis === "row" ? "Header row" : "Header column"}
          </span>
          <span className={cn("b-db-switch", isHeader && "is-on")}>
            <span />
          </span>
        </button>
      )}
      {lineActions(editor, axis).map((group) => (
        <div
          key={group[0].label}
          className="mt-1 border-t border-(--b-line-card) pt-1"
        >
          {group.map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={action.disabled}
              className="b-db-line w-full disabled:opacity-45"
              style={
                action.danger ? { color: "var(--b-danger-ink)" } : undefined
              }
              onClick={() => {
                action.run();
                onClose();
              }}
            >
              <FaIcon name={action.icon} className="h-3.5 w-3.5" />
              {action.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
