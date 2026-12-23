import type { ReactNode } from "react";
import { FaIcon, type FaIconName } from "../../../components/FaIcon";
import type { MarkTool } from "./marks";

export type Tool = "select" | "hand" | "picture" | MarkTool;

export const markToolOf = (tool: Tool): MarkTool | null =>
  tool === "pen" || tool === "box" || tool === "note" ? tool : null;

function ToolButton({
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

function Group({ label, children }: { label: string; children: ReactNode }) {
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

/** The tools at the bottom of the canvas. The pen stands apart because what it makes goes
    with a message and never becomes part of the canvas. */
export function Toolbar({
  tool,
  onTool,
  marked,
  onUndo,
  onClear,
  zoom,
  onZoom,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  /** Whether there are marks to undo. */
  marked: boolean;
  onUndo: () => void;
  onClear: () => void;
  zoom: number;
  onZoom: (zoom: number) => void;
}) {
  const pick = (id: Tool, icon: FaIconName, label: string) => (
    <ToolButton
      icon={icon}
      label={label}
      on={tool === id}
      onClick={() => onTool(id)}
    />
  );
  return (
    <div className="flex flex-wrap justify-center gap-2 pointer-events-none">
      <Group label="Draw on the canvas">
        {pick("pen", "pencil", "Pen")}
        {markToolOf(tool) && (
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
      </Group>
      <Group label="Tools">
        {pick("select", "cursor", "Select")}
        {pick("hand", "hand", "Move the canvas")}
        {pick("picture", "image", "Add a picture of a live screen")}
      </Group>
      {/* On a phone the pen's tools take its place, and two fingers zoom. */}
      <div
        className={`@2xl:block @2xl:absolute @2xl:right-0 @2xl:bottom-0 ${markToolOf(tool) ? "hidden" : ""}`}
      >
        <Group label="Zoom">
          <ToolButton
            icon="minus"
            label="Zoom out"
            onClick={() => onZoom(zoom / 1.25)}
          />
          <button
            type="button"
            onClick={() => onZoom(1)}
            title="Back to 100%"
            className="w-11 h-9 text-xs tabular-nums rounded-(--b-radius) b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <ToolButton
            icon="plus"
            label="Zoom in"
            onClick={() => onZoom(zoom * 1.25)}
          />
        </Group>
      </div>
    </div>
  );
}
