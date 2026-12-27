import type { CSSProperties } from "react";
import { FaIcon } from "../../components/FaIcon";
import { KIND_LOOKS } from "../kinds";
import { titleOf } from "../types";
import { starFiles } from "./actions";
import { FileMenuButton } from "./FileMenu";
import { FileName, Marked } from "./FileName";
import { Owner, When } from "./fileFacts";
import { LineIcon } from "./LineIcon";
import { everything, NOTHING, only } from "./selection";
import {
  type Column,
  type Moment,
  MOMENT_NAMES,
  nextSort,
  type Sort,
} from "./sorting";
import type { ItemProps } from "./useItem";
import { driveActions, useDrive } from "./useDrive";

/* The list as Bolster's Drive shows it since release 1010: a tick box, the icon in a
   tinted tile, the name, the kind as a coloured pill, then the dates, owner and size.
   It used to be a plain icon and the name, without tick boxes or kind.

   The name takes the room that is left. In a narrow list only it and the date fit.
   That goes by the list and not by the screen, because the sidebar can take much of
   it. */
export const COLUMNS =
  "grid grid-cols-[18px_minmax(0,1fr)_104px_40px] @3xl:grid-cols-[18px_minmax(0,1fr)_112px_136px_144px_72px_88px] @5xl:grid-cols-[18px_minmax(0,1fr)_120px_160px_160px_88px_88px] items-center gap-3 pl-3 pr-2";

/* Roles and not a real table. Only the lines on the screen are drawn, each at its own
   height, and a table lays itself out. */
const ROLES = { row: "row", head: "columnheader", cell: "gridcell" };

const MUTED: CSSProperties = { color: "var(--b-pitch-600)" };

/** A kind's own colour, faint, behind its icon and its pill. Grey kinds get HQ's grey. */
const tintOf = (color: string) =>
  color.startsWith("var(")
    ? "var(--b-cement-200)"
    : `color-mix(in srgb, ${color} 16%, transparent)`;

/** The square tick box of Bolster's lists, for one line or for all of them. */
function TickBox({
  state,
  label,
  onClick,
}: {
  state: "on" | "off" | "some";
  label: string;
  onClick: () => void;
}) {
  const on = state !== "off";
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      aria-pressed={state === "some" ? "mixed" : on}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`grid place-items-center w-[18px] h-[18px] rounded-[5px] border transition ${on ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
      style={{
        borderColor: on ? "var(--b-pitch)" : "var(--b-line-input)",
        background: on ? "var(--b-pitch)" : "transparent",
        color: "var(--b-white)",
      }}
    >
      {state === "on" && <FaIcon name="check" className="w-2.5 h-2.5" />}
      {state === "some" && <FaIcon name="minus" className="w-2.5 h-2.5" />}
    </button>
  );
}

/** The names of the columns, on a sunken band. Clicking one sorts by it, and again turns
    it round. The tick box selects every file of the list, or none. */
export function ColumnNames({
  sort,
  onSort,
  moment,
  order,
}: {
  sort: Sort;
  onSort: (sort: Sort) => void;
  moment: Moment;
  /** The ids of the list, for selecting all of them. */
  order: string[];
}) {
  const selection = useDrive((s) => s.selection);
  const chosen = order.filter((id) => selection.ids.has(id)).length;
  const names: { by: Column | null; name: string; wide?: boolean }[] = [
    { by: "title", name: "Name" },
    { by: null, name: "Type", wide: true },
    { by: moment, name: MOMENT_NAMES[moment] },
    { by: "owner", name: "Owner", wide: true },
    { by: "size", name: "Size", wide: true },
  ];
  return (
    <div
      role={ROLES.row}
      tabIndex={-1}
      className={`group ${COLUMNS} h-9 shrink-0 text-xs`}
      style={{
        background: "var(--b-cement-100)",
        borderBottom: "1px solid var(--b-line-card)",
        ...MUTED,
      }}
    >
      <span role={ROLES.head} tabIndex={-1} className="flex">
        <TickBox
          state={chosen === 0 ? "off" : chosen === order.length ? "on" : "some"}
          label={chosen === order.length ? "Select none" : "Select all"}
          onClick={() =>
            driveActions.select(
              chosen === order.length ? NOTHING : everything(order, selection),
            )
          }
        />
      </span>
      {names.map(({ by, name, wide }) =>
        by === null ? (
          <span
            key={name}
            role={ROLES.head}
            tabIndex={-1}
            className="hidden @3xl:block font-medium"
          >
            {name}
          </span>
        ) : (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a columnheader has it
          <span
            key={by}
            role={ROLES.head}
            tabIndex={-1}
            aria-sort={
              sort.by === by ? (sort.down ? "descending" : "ascending") : "none"
            }
            className={wide ? "hidden @3xl:block" : ""}
          >
            <button
              type="button"
              onClick={() => onSort(nextSort(sort, by))}
              className="group/sort inline-flex items-center gap-1.5 -ml-1.5 px-1.5 py-1 rounded-(--b-radius-control) b-hover-btn font-medium"
              style={{ color: sort.by === by ? "var(--b-pitch)" : undefined }}
            >
              {name}
              <FaIcon
                name="chevronDown"
                className={`w-2.5 h-2.5 transition-transform ${sort.by === by ? "" : "opacity-0 group-hover/sort:opacity-40"} ${sort.by === by && !sort.down ? "rotate-180" : ""}`}
              />
            </button>
          </span>
        ),
      )}
      <span />
    </div>
  );
}

/** One file in the list. */
export function FileRow({
  file,
  size,
  selected,
  look,
  moment,
  snippet,
  words,
  path,
  attributes,
  compact = false,
}: ItemProps & { compact?: boolean }) {
  const kind = KIND_LOOKS[file.kind];
  /** One more or one less, as Command-click does. */
  const tick = () => {
    const now = useDrive.getState().selection;
    const ids = new Set(now.ids);
    if (!ids.delete(file.id)) ids.add(file.id);
    driveActions.select({ ids, active: file.id, anchor: file.id });
  };
  return (
    <div
      {...attributes}
      role={ROLES.row}
      tabIndex={-1}
      className={`group ${COLUMNS} h-full text-sm cursor-default select-none ${selected ? "" : "b-hover-btn"}`}
      style={{ ...look, borderBottom: "1px solid var(--b-line-card)" }}
    >
      <span role={ROLES.cell} tabIndex={-1} className="flex">
        <TickBox
          state={selected ? "on" : "off"}
          label={`${selected ? "Deselect" : "Select"} ${titleOf(file)}`}
          onClick={tick}
        />
      </span>
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="flex items-center min-w-0"
      >
        <span
          data-grab
          className="flex items-center gap-3 min-w-0 max-w-full py-1"
        >
          <span
            className={`shrink-0 grid place-items-center ${compact ? "w-7 h-7 rounded-md" : "w-9 h-9 rounded-lg"}`}
            style={{ background: tintOf(kind.color) }}
          >
            <LineIcon file={file} large={!compact} />
          </span>
          <span className="min-w-0">
            <FileName file={file} words={words} />
            {words && (
              <span
                className="block text-xs truncate"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {snippet ? (
                  <>
                    {/* Left out on a narrow list, where it would push the words that
                        were found out of sight. */}
                    {path && (
                      <span className="hidden @3xl:inline">{`${path}: `}</span>
                    )}
                    <Marked text={snippet} words={words} />
                  </>
                ) : (
                  `In ${path || "All files"}`
                )}
              </span>
            )}
          </span>
        </span>
      </span>
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="hidden @3xl:flex min-w-0"
      >
        <span
          className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 truncate"
          style={{
            background: tintOf(kind.color),
            color: kind.color.startsWith("var(")
              ? "var(--b-pitch-700)"
              : kind.color,
          }}
        >
          {kind.name}
        </span>
      </span>
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="min-w-0 flex tabular-nums"
        style={MUTED}
      >
        <When file={file} moment={moment} />
      </span>
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="hidden @3xl:flex min-w-0"
        style={MUTED}
      >
        <Owner file={file} />
      </span>
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="hidden @3xl:block truncate tabular-nums"
        style={MUTED}
      >
        {size}
      </span>
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="flex items-center justify-end"
      >
        {file.kind !== "folder" && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Quick look at ${titleOf(file)}`}
            title="Quick look (Space)"
            onClick={() => {
              driveActions.select(only(file.id));
              driveActions.preview(true);
            }}
            className="hidden @3xl:block p-1.5 rounded-(--b-radius) b-hover-btn opacity-0 group-hover:opacity-100"
            style={{ color: "var(--b-pitch-500)" }}
          >
            <FaIcon name="eye" className="w-3.5 h-3.5" />
          </button>
        )}
        {!file.trashed && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={
              file.starredAt
                ? `Remove star from ${titleOf(file)}`
                : `Star ${titleOf(file)}`
            }
            title={file.starredAt ? "Remove star" : "Star"}
            onClick={() => void starFiles([file], !file.starredAt)}
            className={`hidden @3xl:block p-1.5 rounded-(--b-radius) ${file.starredAt ? "" : "opacity-0 group-hover:opacity-100"}`}
            style={{
              color: file.starredAt ? "var(--b-orange)" : "var(--b-pitch-400)",
            }}
          >
            <FaIcon name="star" className="w-3.5 h-3.5" />
          </button>
        )}
        <span
          className={`pointer-fine:opacity-0 group-hover:opacity-100 focus-within:opacity-100 ${selected ? "pointer-fine:opacity-100" : ""}`}
        >
          <FileMenuButton
            files={[file]}
            hasKeys
            onRename={(f) => driveActions.rename(f.id)}
            onPreview={() => {
              driveActions.select(only(file.id));
              driveActions.preview(true);
            }}
          />
        </span>
      </span>
    </div>
  );
}
