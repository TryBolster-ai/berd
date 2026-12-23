import { useRef, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { canDo, type HqFile } from "../types";
import { Popup } from "../ui/Menu";
import { EditableCell } from "./cells/EditableCell";
import { ColumnMenu } from "./columns/ColumnMenu";
import { NewColumn } from "./columns/NewColumn";
import type { Column, World } from "./model";
import { shownProperties } from "./row/shownProperties";
import { useDatabase, useWorld } from "./store/useDatabase";
import { Anchored } from "./ui/Anchored";
import { TYPES } from "./ui/icons";
import "./ui/parts.css";
import "./ui/values.css";
import "./row/row.css";

/** What a database keeps of a row, above the text of its page. Nothing for a page that
    is not in a database. */
export function RowProperties({
  file,
  readOnly,
}: {
  file: HqFile;
  readOnly: boolean;
}) {
  const databaseId = file.parentId ?? "";
  const database = useDatabase(databaseId);
  const world = useWorld(databaseId);
  if (!database || !world) return null;
  // With what is not saved yet. A row in the trash is not in the database any more.
  const row =
    [...database.rows, ...database.templates].find((r) => r.id === file.id) ??
    file;
  return (
    <Properties
      row={row}
      columns={database.props.columns}
      world={world}
      readOnly={readOnly}
      canBuild={!readOnly && canDo(database.file, "editor")}
      isTemplate={Boolean(file.props?.template)}
    />
  );
}

function Properties({
  row,
  columns,
  world,
  readOnly,
  canBuild,
  isTemplate,
}: {
  row: HqFile;
  columns: Column[];
  world: World<HqFile>;
  readOnly: boolean;
  /** They may change the columns too, and not only what is in them. */
  canBuild: boolean;
  isTemplate: boolean;
}) {
  const databaseId = row.parentId ?? "";
  const [showsAll, setShowsAll] = useState(false);
  const [isAdding, setAdding] = useState(false);
  const { shown, empty } = shownProperties(row, columns, world);
  return (
    <section className="b-db-props" aria-label="Properties">
      {isTemplate && (
        <p className="b-db-template">
          This is a template. New rows start as a copy of it.
        </p>
      )}
      {[...shown, ...(showsAll ? empty : [])].map((column) => (
        <div key={column.id} className="b-db-prop">
          <Name column={column} world={world} canBuild={canBuild} row={row} />
          <EditableCell
            databaseId={databaseId}
            column={column}
            row={row}
            world={world}
            readOnly={readOnly}
          />
        </div>
      ))}
      {(empty.length > 0 || canBuild) && (
        <div className="flex">
          {empty.length > 0 && (
            <button
              type="button"
              className="b-db-line b-db-quiet"
              onClick={() => setShowsAll(!showsAll)}
            >
              <FaIcon
                name="chevronDown"
                className={showsAll ? "h-3 w-3 rotate-180" : "h-3 w-3"}
              />
              {showsAll ? "Show less" : `${empty.length} empty`}
            </button>
          )}
          {canBuild && (
            <Popup
              open={isAdding}
              onOpenChange={setAdding}
              trigger={
                <button type="button" className="b-db-line b-db-quiet">
                  <FaIcon name="plus" className="h-3 w-3" />
                  Add a property
                </button>
              }
            >
              <NewColumn
                databaseId={databaseId}
                world={world}
                onClose={() => setAdding(false)}
              />
            </Popup>
          )}
        </div>
      )}
    </section>
  );
}

function Name({
  column,
  world,
  canBuild,
  row,
}: {
  column: Column;
  world: World<HqFile>;
  canBuild: boolean;
  row: HqFile;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const look = (
    <>
      <FaIcon name={TYPES[column.type].icon} className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{column.name}</span>
    </>
  );
  if (!canBuild)
    return (
      <span className="b-db-prop-name" title={column.hint}>
        {look}
      </span>
    );
  return (
    <>
      <button
        ref={button}
        type="button"
        className="b-db-prop-name"
        title={column.hint}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setOpen(true)}
      >
        {look}
      </button>
      {isOpen && (
        <Anchored
          at={button.current}
          label={column.name}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        >
          <ColumnMenu
            databaseId={row.parentId ?? ""}
            column={column}
            world={world}
            onClose={() => setOpen(false)}
          />
        </Anchored>
      )}
    </>
  );
}
