import { useRef } from "react";
import { FaIcon } from "../../../../components/FaIcon";
import { RightClickMenu } from "../../../ui/Menu";
import { CellView, RowTitle } from "../../cells/CellView";
import { TITLE } from "../../model";
import { mineActions, viewKey } from "../../store/mine";
import { openMenuFrom } from "../../ui/menuAt";
import { useViewHere, type ViewHere } from "../../ViewContext";
import { useCards } from "../cards/useCards";
import { dragLines } from "../dragLines";
import { NothingHere } from "../NothingHere";
import { GroupLine } from "../table/GroupLine";
import type { RowLine } from "../table/lines";
import { useLines } from "../table/useLines";
import "../table/lines.css";
import "./list.css";

/** One line for each row: its name, and at the end what else it should show. */
export function ListView() {
  const here = useViewHere();
  const { view, databaseId, rows, addRow, openRow } = here;
  const body = useRef<HTMLDivElement>(null);
  const lines = useLines(body);
  const { entries, handlers } = useCards();
  const key = viewKey(databaseId, view.id);
  const add = (group?: string) => {
    const id = addRow({ group });
    if (id) openRow(id);
  };
  return (
    <RightClickMenu entries={entries}>
      <div ref={body} className="b-db-list" data-cards="list" {...handlers}>
        <div aria-hidden="true" style={{ height: lines.before }} />
        {lines.shown.map(({ line, index }) => (
          <div key={line.key} data-index={index}>
            {line.kind === "group" && (
              <GroupLine
                name={line.group.key}
                count={line.group.rows.length}
                isClosed={line.isClosed}
                onToggle={() => mineActions.toggleGroup(key, line.group.key)}
                onAdd={() => add(line.group.key)}
              />
            )}
            {line.kind === "row" && <Line line={line} here={here} />}
            {line.kind === "add" && (
              <button
                type="button"
                className="b-db-new"
                onClick={() => add(line.group)}
              >
                <FaIcon name="plus" className="h-3 w-3" />
                New
              </button>
            )}
          </div>
        ))}
        <div aria-hidden="true" style={{ height: lines.after }} />
        {rows.length === 0 && <NothingHere />}
        {lines.left > 0 && (
          <button
            type="button"
            className="b-db-line b-db-quiet"
            onClick={lines.showMore}
          >
            <FaIcon name="chevronDown" className="h-3 w-3" />
            Show {lines.left} more
          </button>
        )}
      </div>
    </RightClickMenu>
  );
}

function Line({ line, here }: { line: RowLine; here: ViewHere }) {
  const { row, group } = line;
  const { columns, world, readOnly, openRow, openId } = here;
  return (
    // biome-ignore lint/a11y/useSemanticElements: links can be in it, which a button cannot have
    <div
      role="button"
      tabIndex={0}
      data-row={row.id}
      data-line={line.key}
      data-in={group}
      aria-label={row.title || "Untitled"}
      className={openId === row.id ? "b-db-item is-open" : "b-db-item"}
      onClick={() => openRow(row.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        openRow(row.id);
      }}
    >
      {!readOnly && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Row menu, or drag to move"
          className="b-db-grip"
          onClick={(e) => {
            e.stopPropagation();
            openMenuFrom(e.currentTarget);
          }}
          onPointerDown={(e) => {
            const look = e.currentTarget.closest<HTMLElement>("[data-line]");
            const list = look?.closest<HTMLElement>(".b-db-list");
            if (look && list) dragLines(e, here, look, list, [row]);
          }}
        >
          <FaIcon name="gripVertical" className="h-3 w-3" />
        </button>
      )}
      <span className="b-db-item-name">
        {!row.icon && (
          <FaIcon
            name="fileText"
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: "var(--b-pitch-400)" }}
          />
        )}
        <RowTitle row={row} />
      </span>
      {columns.map((c) => {
        const value = c.id === TITLE ? null : world.value(row, c);
        if (value === null || value === undefined) return null;
        return (
          <span key={c.id} className="b-db-item-value" title={c.name}>
            <CellView row={row} column={c} world={world} />
          </span>
        );
      })}
    </div>
  );
}
