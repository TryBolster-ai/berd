import { FaIcon } from "../../../../components/FaIcon";
import { DropMenu } from "../../../ui/Menu";
import { CellEditor, hasEditor } from "../../cells/CellEditor";
import { cellEdit, optionChanges } from "../../cells/saveCell";
import { type Column, TITLE } from "../../model";
import { databaseActions } from "../../store/actions";
import { TYPES } from "../../ui/icons";
import { deletePicked, duplicate } from "./commands";
import type { Grid } from "./grid";
import { useRef, useState } from "react";
import "./lines.css";

/** What can be done with all rows that were picked. Shows only while there are some. */
export function PickedBar({ grid }: { grid: Grid }) {
  const { picked } = grid.state;
  const { here } = grid;
  const bar = useRef<HTMLDivElement>(null);
  const [column, setColumn] = useState<Column | null>(null);
  const rows = picked.size ? grid.chosenRows() : [];
  if (rows.length === 0) return null;
  const columns = here.database.props.columns.filter(
    (c) => c.id !== TITLE && (hasEditor(c.type) || c.type === "checkbox"),
  );
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Picked rows"
      className="b-db-picked"
    >
      <span className="px-2 font-medium">
        {rows.length === 1 ? "1 row" : `${rows.length} rows`}
      </span>
      <DropMenu
        align="start"
        entries={columns.map((c) => ({
          label: c.name,
          icon: TYPES[c.type].icon,
          ...(c.type === "checkbox"
            ? {
                items: [true, false].map((on) => ({
                  label: on ? "Tick" : "Take the tick away",
                  onSelect: () =>
                    void databaseActions.edit(
                      here.databaseId,
                      ...rows.map((r) => cellEdit(r.id, c, on || null)),
                    ),
                })),
              }
            : { onSelect: () => setColumn(c) }),
        }))}
      >
        <button type="button" className="b-db-line">
          <FaIcon name="pencil" className="h-3.5 w-3.5" />
          Set
        </button>
      </DropMenu>
      <button
        type="button"
        className="b-db-line"
        onClick={() => duplicate(grid)}
      >
        <FaIcon name="copy" className="h-3.5 w-3.5" />
        Duplicate
      </button>
      <button
        type="button"
        className="b-db-line"
        style={{ color: "var(--b-danger-ink)" }}
        onClick={() => deletePicked(grid)}
      >
        <FaIcon name="trash" className="h-3.5 w-3.5" />
        Delete
      </button>
      <button
        type="button"
        className="b-tool"
        aria-label="Pick none"
        onClick={() => grid.set({ picked: new Set() })}
      >
        <FaIcon name="x" className="h-3 w-3" />
      </button>
      {column && bar.current && (
        <CellEditor
          at={bar.current}
          databaseId={here.databaseId}
          column={column}
          row={rows[0]}
          // It starts empty: the rows may all have something else.
          value={null}
          onSave={(value, options) =>
            databaseActions.save(here.databaseId, {
              changes: optionChanges(column, options),
              edits: rows.map((r) => cellEdit(r.id, column, value)),
            })
          }
          onClose={() => setColumn(null)}
        />
      )}
    </div>
  );
}
