import type { CSSProperties } from "react";
import { FaIcon } from "../../components/FaIcon";
import { titleOf } from "../types";
import { starFiles } from "./actions";
import { FileMenuButton } from "./FileMenu";
import { FileName, Marked } from "./FileName";
import { Owner, When } from "./fileFacts";
import { LineIcon } from "./LineIcon";
import { only } from "./selection";
import {
  type Column,
  type Moment,
  MOMENT_NAMES,
  nextSort,
  type Sort,
} from "./sorting";
import type { ItemProps } from "./useItem";
import { driveActions } from "./useDrive";

/** The name takes the room that is left. In a narrow list only it and the date fit.
    That goes by the list and not by the screen, because the sidebar can take much of
    it. */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_104px_40px] @3xl:grid-cols-[minmax(0,1fr)_136px_144px_72px_64px] @5xl:grid-cols-[minmax(0,1fr)_176px_160px_88px_64px] items-center gap-3 pl-3 pr-2";

/* Roles and not a real table. Only the lines on the screen are drawn, each at its own
   height, and a table lays itself out. */
const ROLES = { row: "row", head: "columnheader", cell: "gridcell" };

const MUTED: CSSProperties = { color: "var(--b-pitch-600)" };

/** The names of the columns. Clicking one sorts by it, and again turns it round. */
export function ColumnNames({
  sort,
  onSort,
  moment,
}: {
  sort: Sort;
  onSort: (sort: Sort) => void;
  moment: Moment;
}) {
  const names: { by: Column; name: string; wide?: boolean }[] = [
    { by: "title", name: "Name" },
    { by: moment, name: MOMENT_NAMES[moment] },
    { by: "owner", name: "Owner", wide: true },
    { by: "size", name: "Size", wide: true },
  ];
  return (
    <div
      role={ROLES.row}
      tabIndex={-1}
      className={`${COLUMNS} h-9 shrink-0 text-xs`}
      style={{ borderBottom: "1px solid var(--b-line-card)", ...MUTED }}
    >
      {names.map(({ by, name, wide }) => (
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
            className="group inline-flex items-center gap-1.5 -ml-1.5 px-1.5 py-1 rounded-(--b-radius-control) b-hover-btn font-medium"
            style={{ color: sort.by === by ? "var(--b-pitch)" : undefined }}
          >
            {name}
            <FaIcon
              name="arrowUp"
              className={`w-2.5 h-2.5 transition-transform ${sort.by === by ? "" : "opacity-0 group-hover:opacity-40"} ${sort.by === by && sort.down ? "rotate-180" : ""}`}
            />
          </button>
        </span>
      ))}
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
}: ItemProps) {
  return (
    <div
      {...attributes}
      role={ROLES.row}
      tabIndex={-1}
      className={`group ${COLUMNS} h-full text-sm cursor-default select-none ${selected ? "" : "b-hover-btn"}`}
      style={{ ...look, borderBottom: "1px solid var(--b-line-card)" }}
    >
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="flex items-center min-w-0"
      >
        <span
          data-grab
          className="flex items-center gap-3 min-w-0 max-w-full py-1"
        >
          <LineIcon file={file} large />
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
        className="min-w-0 flex"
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
        className="hidden @3xl:block truncate"
        style={MUTED}
      >
        {size}
      </span>
      <span
        role={ROLES.cell}
        tabIndex={-1}
        className="flex items-center justify-end"
      >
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
