import { useState } from "react";
import { FaIcon, type FaIconName } from "../../../components/FaIcon";
import type { HqFile } from "../../types";
import { NameField } from "../cells/OptionMenu";
import {
  canGroupBy,
  type Column,
  type ColumnType,
  newId,
  RULES,
  type View,
  type World,
} from "../model";
import { databaseActions } from "../store/actions";
import { mineActions, viewKey } from "../store/mine";
import { TYPES } from "../ui/icons";
import { ColumnSettings, hasSettings } from "./ColumnSettings";
import { TypeChanger } from "./TypePicker";

type Screen = "main" | "type" | "settings";

/** These hold nothing until they are set up. */
const NEEDS_SETTINGS: ColumnType[] = ["formula", "rollup", "select", "multi"];

/**
 * Everything that can be done with a column: what it is called, what goes in it, how
 * this view sorts by it, and whether it shows here.
 */
export function ColumnMenu({
  databaseId,
  column,
  view,
  world,
  isNew = false,
  onClose,
  onInsert,
}: {
  databaseId: string;
  column: Column;
  /** Left out above the text of a row's page, which has no view. */
  view?: View;
  world: World<HqFile>;
  /** Just made, so what it is called and what it needs come first: the options of a
      select, or what a formula works out. */
  isNew?: boolean;
  onClose: () => void;
  onInsert?: (side: "left" | "right") => void;
}) {
  const [screen, setScreen] = useState<Screen>(
    isNew && NEEDS_SETTINGS.includes(column.type) ? "settings" : "main",
  );
  const isTitle = column.type === "title";
  const shared = { databaseId, column, world };
  const name = (
    <NameField
      name={column.name}
      isNew={isNew}
      onSave={(name) =>
        void databaseActions.change(databaseId, {
          do: "column.change",
          id: column.id,
          set: { name },
        })
      }
      onEnter={onClose}
    />
  );

  if (screen === "type")
    return (
      <div className="w-72">
        <Back onClick={() => setScreen("main")} />
        <TypeChanger {...shared} onDone={onClose} />
      </div>
    );
  if (screen === "settings")
    return (
      <div className="w-72 pb-1">
        <Back onClick={() => setScreen("main")} />
        {isNew && <div className="px-2 pt-1">{name}</div>}
        <ColumnSettings {...shared} />
      </div>
    );

  const then = (work: () => void) => () => {
    onClose();
    work();
  };
  const change = databaseActions.change;
  return (
    <div className="w-60 p-1">
      {name}
      {!isTitle && (
        <Row
          icon={TYPES[column.type].icon}
          onClick={() => setScreen("type")}
          more
        >
          {TYPES[column.type].name}
        </Row>
      )}
      {hasSettings(column) && (
        <Row icon="settings" onClick={() => setScreen("settings")} more>
          Settings
        </Row>
      )}
      {view && (
        <>
          <Line />
          <ViewRows {...shared} view={view} then={then} />
        </>
      )}
      <Line />
      {onInsert && (
        <>
          {!isTitle && (
            <Row icon="arrowLeft" onClick={then(() => onInsert("left"))}>
              Insert left
            </Row>
          )}
          <Row icon="arrowRight" onClick={then(() => onInsert("right"))}>
            Insert right
          </Row>
        </>
      )}
      {!isTitle && (
        <>
          <Row
            icon="copy"
            onClick={then(() => {
              const { id: _id, mirror: _m, mirrorOf: _o, ...settings } = column;
              void change(databaseId, {
                do: "column.add",
                column: { ...settings, id: newId() },
                view: view?.id,
              });
            })}
          >
            Duplicate without its values
          </Row>
          <Row
            icon="trash"
            danger
            onClick={then(
              () =>
                void change(databaseId, { do: "column.remove", id: column.id }),
            )}
          >
            Delete
          </Row>
        </>
      )}
    </div>
  );
}

/** What concerns only this view. Sorting is their own until they save it for
    everyone. */
function ViewRows({
  databaseId,
  column,
  view,
  world,
  then,
}: {
  databaseId: string;
  column: Column;
  view: View;
  world: World<HqFile>;
  then: (work: () => void) => () => void;
}) {
  const key = viewKey(databaseId, view.id);
  const sort = (down: boolean) =>
    then(() =>
      mineActions.draft(key, {
        sorts: [
          { column: column.id, down },
          ...view.sorts.filter((s) => s.column !== column.id),
        ],
      }),
    );
  const rules = RULES[world.kindOf(databaseId, column)];
  const change = databaseActions.change;
  const isGrouped = view.group?.column === column.id;
  return (
    <>
      <Row icon="arrowUp" onClick={sort(false)}>
        Sort up
      </Row>
      <Row icon="arrowDown" onClick={sort(true)}>
        Sort down
      </Row>
      <Row
        icon="filter"
        onClick={then(() =>
          mineActions.draft(key, {
            filter: {
              id: view.filter?.id ?? newId(),
              all: view.filter?.all ?? true,
              of: [
                ...(view.filter?.of ?? []),
                { id: newId(), column: column.id, is: rules[0], value: null },
              ],
            },
          }),
        )}
      >
        Filter
      </Row>
      {canGroupBy(column) && (
        <Row
          icon="layers"
          onClick={then(
            () =>
              void change(databaseId, {
                do: "view.change",
                id: view.id,
                set: {
                  group: isGrouped ? null : { column: column.id, hidden: [] },
                },
              }),
          )}
        >
          {isGrouped ? "Stop grouping" : "Group by this"}
        </Row>
      )}
      {column.type !== "title" && (
        <Row
          icon="minus"
          onClick={then(
            () =>
              void change(databaseId, {
                do: "view.column",
                id: view.id,
                column: column.id,
                set: { hidden: true },
              }),
          )}
        >
          Hide in this view
        </Row>
      )}
    </>
  );
}

function Back({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="b-db-line m-1 mb-0" onClick={onClick}>
      <FaIcon name="chevronRight" className="h-3 w-3 rotate-180" />
      Back
    </button>
  );
}

const Line = () => (
  <div className="my-1 h-px" style={{ background: "var(--b-line-card)" }} />
);

function Row({
  icon,
  children,
  onClick,
  danger = false,
  more = false,
}: {
  icon: FaIconName;
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  /** Opens something else. */
  more?: boolean;
}) {
  return (
    <button
      type="button"
      className="b-db-line w-full"
      style={danger ? { color: "var(--b-danger-ink)" } : undefined}
      onClick={onClick}
    >
      <FaIcon name={icon} className="h-3.5 w-3.5" />
      <span className="flex-1 truncate text-left">{children}</span>
      {more && <FaIcon name="chevronRight" className="h-2.5 w-2.5" />}
    </button>
  );
}
