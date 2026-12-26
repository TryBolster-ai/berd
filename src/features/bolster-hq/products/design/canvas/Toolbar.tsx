import type { FaIconName } from "../../../components/FaIcon";
import type { MarkTool } from "../../../markup/marks";
import {
  type Pen,
  PenTools,
  ToolButton,
  ToolGroup,
} from "../../../markup/PenTools";

export type Tool = "select" | "hand" | "picture" | MarkTool;

export const markToolOf = (tool: Tool): MarkTool | null =>
  tool === "pen" || tool === "box" || tool === "note" ? tool : null;

const PENS: Pen[] = [
  { id: "pen", icon: "pencil", label: "Pen" },
  { id: "box", icon: "square", label: "Box" },
  { id: "note", icon: "message", label: "Note" },
];

/** The tools at the bottom of the canvas. The pen stands apart because what it makes goes
    with a message and never becomes part of the canvas. */
export function Toolbar({
  tool,
  onTool,
  marked,
  onUndo,
  onClear,
  onPutInMessage,
  zoom,
  onZoom,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  /** Whether there are marks to undo. */
  marked: boolean;
  onUndo: () => void;
  onClear: () => void;
  /** One-click action to drop the marked-up canvas screenshot into the main chat. */
  onPutInMessage?: () => void;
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
      <PenTools
        label="Draw on the canvas"
        pens={PENS}
        tool={markToolOf(tool)}
        onTool={onTool}
        marked={marked}
        onUndo={onUndo}
        onClear={onClear}
      />
      {onPutInMessage && (
        <div className="pointer-events-auto flex items-center">
          <button
            type="button"
            onClick={onPutInMessage}
            className="b-btn b-btn-bolster h-10 px-3 text-xs whitespace-nowrap"
          >
            Put in message
          </button>
        </div>
      )}
      <ToolGroup label="Tools">
        {pick("select", "cursor", "Select")}
        {pick("hand", "hand", "Move the canvas")}
        {pick("picture", "image", "Add a picture of a live screen")}
      </ToolGroup>
      {/* On a phone the pen's tools take its place, and two fingers zoom. */}
      <div
        className={`@2xl:block @2xl:absolute @2xl:right-0 @2xl:bottom-0 ${markToolOf(tool) ? "hidden" : ""}`}
      >
        <ToolGroup label="Zoom">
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
        </ToolGroup>
      </div>
    </div>
  );
}
