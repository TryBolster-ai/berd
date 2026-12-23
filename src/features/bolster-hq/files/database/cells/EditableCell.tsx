import { useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import type { HqFile } from "../../types";
import type { CellValue, Column, World } from "../model";
import { CellEditor, hasEditor } from "./CellEditor";
import { CellView } from "./CellView";
import { saveCell } from "./saveCell";

/** A value outside a table, such as above the text of a row's page: a button that opens
    its editor. */
export function EditableCell({
  databaseId,
  column,
  row,
  world,
  readOnly,
  empty = "Empty",
  className,
}: {
  databaseId: string;
  column: Column;
  row: HqFile;
  world: World<HqFile>;
  readOnly: boolean;
  empty?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [isOpen, setOpen] = useState(false);
  const value = world.value(row, column);
  const look = <CellView row={row} column={column} world={world} wrap />;
  const isEmpty = value === null && column.type !== "checkbox";
  const shown = isEmpty ? <span className="b-db-quiet">{empty}</span> : look;
  const isTick = column.type === "checkbox";
  if (readOnly || (!isTick && !hasEditor(column.type)))
    return <div className={cn("b-db-value is-fixed", className)}>{shown}</div>;
  const press = () => {
    if (isTick) void saveCell(databaseId, row, column, value !== true || null);
    else setOpen(true);
  };
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: its role is below. It is no button element, because a link can be in it */}
      <div
        ref={box}
        className={cn("b-db-value", className)}
        {...(isTick
          ? { role: "checkbox", "aria-checked": value === true }
          : {
              role: "button",
              "aria-haspopup": "dialog" as const,
              "aria-expanded": isOpen,
            })}
        {...{
          tabIndex: 0,
          "aria-label": `${column.name}: ${world.text(row, column) || "empty"}`,
        }}
        onClick={press}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          press();
        }}
      >
        {shown}
      </div>
      {isOpen && box.current && (
        <CellEditor
          at={box.current}
          databaseId={databaseId}
          column={column}
          row={row}
          value={value as CellValue}
          onSave={(next, options) =>
            void saveCell(databaseId, row, column, next, options)
          }
          onClose={() => {
            setOpen(false);
            box.current?.focus();
          }}
        />
      )}
    </>
  );
}
