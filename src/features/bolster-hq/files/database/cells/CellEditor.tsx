import { type ComponentType, useRef } from "react";
import type { ColumnType } from "../model";
import { Anchored } from "../ui/Anchored";
import { DateEditor } from "./DateEditor";
import { FilesEditor } from "./FilesEditor";
import { OptionsEditor } from "./OptionsEditor";
import { PeopleEditor } from "./PeopleEditor";
import { RelationEditor } from "./RelationEditor";
import type { CellEditorProps } from "./types";
import { WordsEditor } from "./WordsEditor";

const EDITORS: Partial<Record<ColumnType, ComponentType<CellEditorProps>>> = {
  title: WordsEditor,
  text: WordsEditor,
  number: WordsEditor,
  link: WordsEditor,
  email: WordsEditor,
  phone: WordsEditor,
  select: OptionsEditor,
  status: OptionsEditor,
  multi: OptionsEditor,
  date: DateEditor,
  person: PeopleEditor,
  files: FilesEditor,
  relation: RelationEditor,
};

/** A checkbox changes with one press, and what HQ works out cannot be changed. */
export const hasEditor = (type: ColumnType) => type in EDITORS;

const isTyped = (type: ColumnType) => EDITORS[type] === WordsEditor;

/** Changes one cell, over the cell itself. The same in every view. */
export function CellEditor({
  at,
  ...props
}: Omit<CellEditorProps, "isOver"> & { at: Element }) {
  const { column, onClose } = props;
  const isOver = useRef(false);
  const Editor = EDITORS[column.type];
  if (!Editor) return null;
  const { width } = at.getBoundingClientRect();
  return (
    <Anchored
      at={at}
      cover
      label={column.name}
      onClose={() => onClose(null)}
      onEscape={() => {
        isOver.current = true;
      }}
      className={isTyped(column.type) ? "b-db-over" : undefined}
    >
      <div
        style={
          isTyped(column.type)
            ? { width: Math.max(width, 160) }
            : column.type === "date" || column.type === "files"
              ? undefined
              : { width: Math.max(Math.min(width, 420), 260) }
        }
      >
        <Editor
          {...props}
          isOver={isOver}
          onClose={(then) => {
            isOver.current = true;
            onClose(then);
          }}
        />
      </div>
    </Anchored>
  );
}
