import type { ReactNode } from "react";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import type { MarkTool } from "./marks";

export function ToolButton({
  icon,
  label,
  on,
  disabled,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  /** Left out for a button that does something once. */
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={on}
      title={label}
      className={`inline-grid place-items-center w-9 h-9 rounded-(--b-radius) disabled:opacity-40 ${on ? "" : "b-hover-btn"}`}
      style={
        on
          ? {
              background: "var(--b-blueprint-50)",
              color: "var(--b-blueprint-600)",
            }
          : { color: "var(--b-pitch)" }
      }
    >
      <FaIcon name={icon} className="w-4 h-4" />
    </button>
  );
}

/** Buttons that belong together, on a card that floats over what they work on. */
export function ToolGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className="b-card p-1 flex items-center gap-1 pointer-events-auto"
      style={{ boxShadow: "var(--b-shadow-md)" }}
    >
      {children}
    </div>
  );
}

export interface Pen {
  id: MarkTool;
  icon: FaIconName;
  label: string;
}

/** What people draw with, and taking it back. Only the first pen is there until one of
    them is in hand, so that a canvas with other tools does not begin with a row of pens. */
export function PenTools({
  label,
  pens,
  tool,
  onTool,
  marked,
  onUndo,
  onClear,
}: {
  label: string;
  pens: Pen[];
  /** null while something else is in hand. */
  tool: MarkTool | null;
  onTool: (tool: MarkTool) => void;
  /** Whether there are marks to undo. */
  marked: boolean;
  onUndo: () => void;
  /** Left out where the marks have a Cancel of their own. */
  onClear?: () => void;
}) {
  return (
    <ToolGroup label={label}>
      {(tool ? pens : pens.slice(0, 1)).map((pen) => (
        <ToolButton
          key={pen.id}
          icon={pen.icon}
          label={pen.label}
          on={tool === pen.id}
          onClick={() => onTool(pen.id)}
        />
      ))}
      {tool && (
        <>
          <span
            className="w-px h-5 mx-1"
            style={{ background: "var(--b-line-card)" }}
          />
          <ToolButton
            icon="undo"
            label="Undo the last mark"
            disabled={!marked}
            onClick={onUndo}
          />
          {onClear && (
            <ToolButton
              icon="x"
              label="Clear your marks"
              disabled={!marked}
              onClick={onClear}
            />
          )}
        </>
      )}
    </ToolGroup>
  );
}
