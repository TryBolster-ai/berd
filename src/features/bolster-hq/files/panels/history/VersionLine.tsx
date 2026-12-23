import { useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import type { FileVersion } from "../../types";
import { Faces, listOf, useNames } from "../people";
import { exactly } from "../when";
import { authorsOf, specialOf, timesOf, type VersionRow } from "./versionList";

/** Up and down go through the versions, as in any list. */
function onArrows(e: React.KeyboardEvent<HTMLElement>) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!by) return;
  const all = [
    ...(e.currentTarget
      .closest("[data-versions]")
      ?.querySelectorAll<HTMLElement>("[data-version]") ?? []),
  ];
  all[all.indexOf(e.currentTarget) + by]?.focus();
  e.preventDefault();
}

/** One line of the history, or a run of edits that opens to show each. */
export function VersionLine({
  row,
  versions,
  selectedId,
  currentId,
  indent = false,
  onSelect,
  children,
}: {
  row: VersionRow;
  versions: FileVersion[];
  selectedId: string | null;
  currentId: string | null;
  indent?: boolean;
  onSelect: (version: FileVersion) => void;
  /** What can be done with the selected one. */
  children: (version: FileVersion) => React.ReactNode;
}) {
  const { nameOf } = useNames();
  const [version] = row;
  const folded = row.length > 1;
  const holdsSelected = row.some((v) => v.id === selectedId);
  const [opened, setOpened] = useState(false);
  const open = folded && (opened || holdsSelected);
  const selected = !folded && holdsSelected;
  const authors = authorsOf(row);
  const names = listOf(authors.map(nameOf));
  const special = folded
    ? `${row.length} versions`
    : specialOf(version, versions);

  return (
    <li>
      <div
        className="flex items-start rounded-(--b-radius)"
        style={selected ? { background: "var(--b-selected-bg)" } : undefined}
      >
        <button
          type="button"
          data-version={version.id}
          aria-current={selected || undefined}
          onKeyDown={onArrows}
          title={exactly(version.updatedAt)}
          onClick={() => {
            setOpened(true);
            onSelect(version);
          }}
          className={`flex-1 min-w-0 flex items-start gap-2.5 py-2 pr-2 text-left rounded-(--b-radius) ${indent ? "pl-11" : "pl-2"} ${selected ? "" : "b-hover-btn"}`}
        >
          <span className="pt-0.5 w-7 shrink-0">
            {version.kind === "agent" && !folded ? (
              <span
                className="w-6 h-6 grid place-items-center rounded-full"
                style={{
                  background: "var(--b-ai-bg)",
                  color: "var(--b-ai-fg)",
                }}
              >
                <FaIcon name="sparkles" className="w-3 h-3" />
              </span>
            ) : (
              <Faces
                ids={authors.slice(0, 2)}
                size={authors.length > 1 ? 15 : 21}
                ring
              />
            )}
          </span>
          <span className="flex-1 min-w-0">
            <span
              className="flex items-center gap-2 text-sm"
              style={{ color: "var(--b-pitch)" }}
            >
              <span className={version.name ? "font-medium truncate" : ""}>
                {(!folded && version.name) || timesOf(row)}
              </span>
              {version.id === currentId && (
                <span
                  className="px-1.5 py-px rounded-(--b-radius-control) text-xs"
                  style={{
                    background: "var(--b-cement-200)",
                    color: "var(--b-pitch-700)",
                  }}
                >
                  Now
                </span>
              )}
            </span>
            <span
              className="block text-xs mt-0.5"
              style={{ color: "var(--b-pitch-600)" }}
            >
              {!folded && version.name && `${timesOf(row)} · `}
              {version.kind === "agent" && !folded
                ? `Agent, asked by ${names}`
                : [names, special].filter(Boolean).join(" · ")}
            </span>
          </span>
        </button>
        {folded && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Each version of ${timesOf(row)}`}
            disabled={holdsSelected}
            onClick={() => setOpened(!opened)}
            className="p-2 mt-1 mr-1 rounded-(--b-radius) b-hover-btn"
            style={{ color: "var(--b-pitch-500)" }}
          >
            <FaIcon
              name="chevronRight"
              className={`w-3 h-3 transition-transform ${open ? "rotate-90" : ""}`}
            />
          </button>
        )}
      </div>
      {selected && children(version)}
      {open && (
        <ol>
          {row.map((v) => (
            <VersionLine
              key={v.id}
              row={[v]}
              versions={versions}
              selectedId={selectedId}
              currentId={currentId}
              indent
              onSelect={onSelect}
            >
              {children}
            </VersionLine>
          ))}
        </ol>
      )}
    </li>
  );
}
