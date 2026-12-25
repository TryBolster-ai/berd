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

/** The pen and what goes with it. The rest is only there while one of them is in hand. */
export function PenTools({
  tool,
  onTool,
  marked,
  onUndo,
  onClear,
}: {
  /** null while something else is in hand. */
  tool: MarkTool | null;
  onTool: (tool: MarkTool) => void;
  /** Whether there are marks to undo. */
  marked: boolean;
  onUndo: () => void;
  onClear: () => void;
}) {
  const pick = (id: MarkTool, icon: FaIconName, label: string) => (
    <ToolButton
      icon={icon}
      label={label}
      on={tool === id}
      onClick={() => onTool(id)}
    />
  );
  return (
    <ToolGroup label="Draw on the canvas">
      {pick("pen", "pencil", "Pen")}
      {tool && (
        <>
          {pick("box", "square", "Box")}
          {pick("note", "message", "Note")}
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
          <ToolButton
            icon="x"
            label="Clear your marks"
            disabled={!marked}
            onClick={onClear}
          />
        </>
      )}
    </ToolGroup>
  );
}
