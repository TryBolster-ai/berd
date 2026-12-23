import type { ReactNode } from "react";
import { FaIcon } from "../../../components/FaIcon";

/** Above the text: what can be done with it, and where they are in it. */
export function TextBar({
  finding,
  wrap,
  place: { line, column },
  note,
  onFind,
  onWrap,
  onLink,
  onComment,
}: {
  finding: boolean;
  wrap: boolean;
  place: { line: number; column: number };
  /** Why it cannot be changed, when that needs saying. */
  note: string | null;
  onFind: () => void;
  onWrap: () => void;
  /** Copies a link to the line they are on. */
  onLink: () => void;
  /** Null when nothing is selected, or they may not comment. */
  onComment: (() => void) | null;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Text"
      className="shrink-0 flex items-center gap-1 px-2 h-10 text-xs"
      style={{
        borderBottom: "1px solid var(--b-line-card)",
        color: "var(--b-pitch-600)",
      }}
    >
      <Toggle on={finding} onClick={onFind}>
        <FaIcon name="search" className="w-3.5 h-3.5" />
        Find
      </Toggle>
      <Toggle on={wrap} onClick={onWrap}>
        Wrap lines
      </Toggle>
      {onComment && (
        <Toggle onClick={onComment}>
          <FaIcon name="message" className="w-3.5 h-3.5" />
          Comment
        </Toggle>
      )}
      <span className="flex-1 min-w-0 truncate text-right">{note}</span>
      <button
        type="button"
        title="Copy a link to this line"
        onClick={onLink}
        onMouseDown={(e) => e.preventDefault()}
        className="hidden sm:inline px-2 py-1.5 rounded-(--b-radius-control) b-hover-btn whitespace-nowrap tabular-nums"
      >
        Line {line}, column {column}
      </button>
    </div>
  );
}

function Toggle({
  on,
  onClick,
  children,
}: {
  on?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      // The text keeps its selection.
      onMouseDown={(e) => e.preventDefault()}
      className="flex items-center gap-1.5 px-2 py-1.5 rounded-(--b-radius-control) b-hover-btn whitespace-nowrap"
      style={
        on
          ? {
              background: "var(--b-nav-active-bg)",
              color: "var(--b-nav-active-fg)",
            }
          : undefined
      }
    >
      {children}
    </button>
  );
}
