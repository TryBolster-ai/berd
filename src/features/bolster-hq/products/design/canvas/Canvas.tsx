import type { ReactNode } from "react";
import { DrawingLayer } from "../../../markup/DrawingLayer";
import { MarkLayer } from "../../../markup/MarkLayer";
import type { Mark } from "../../../markup/marks";
import { World } from "../../../markup/World";
import { markToolOf, type Tool, Toolbar } from "./Toolbar";
import type { useCanvasView } from "./useCanvasView";

/** The canvas with its tools: what stands on it, the marks over that, and the toolbar in
    front, which does not move with it. */
export function Canvas({
  canvas,
  tool,
  onTool,
  marks,
  onMarks,
  topBar,
  underlay,
  onPutMarksInMessage,
  notice,
  children,
}: {
  canvas: ReturnType<typeof useCanvasView>;
  tool: Tool;
  onTool: (tool: Tool) => void;
  marks: Mark[];
  onMarks: (next: (marks: Mark[]) => Mark[]) => void;
  /** Floating bar anchored at the top-left of the infinite canvas (e.g. design system picker). */
  topBar?: ReactNode;
  /** Screen-space layer rendered beneath `<World>` (for crisp vector iframes at any zoom). */
  underlay?: ReactNode;
  /** One-click button in the floating toolbar to drop the marked-up canvas into the main chat. */
  onPutMarksInMessage?: () => void;
  /** One line above the tools. */
  notice: ReactNode;
  children: ReactNode;
}) {
  const { view, dragging, spaceHeld, pinching } = canvas;
  const moving = tool === "hand" || spaceHeld || dragging;
  const markTool = markToolOf(tool);
  const step = Math.max(16, 32 * view.zoom);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only hands the focus on
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above, and only after a mouse
    <div
      {...canvas.areaProps}
      className="relative flex-1 min-h-0 min-w-0 @container"
      /* A button pressed with the mouse keeps the focus, and would take the next space
         bar for itself. People hold that to move the canvas, so the canvas gets it. */
      onClick={(e) => {
        if (e.detail && (e.target as Element).closest("button"))
          canvas.viewport.current?.focus({ preventScroll: true });
      }}
    >
      <div
        {...canvas.viewportProps}
        role="application"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move it
        tabIndex={0}
        aria-label="Canvas. The arrow keys move it"
        className={`absolute inset-0 overflow-hidden touch-none select-none outline-none focus-visible:ring-inset focus-visible:ring-offset-0 ${dragging ? "cursor-grabbing" : moving ? "cursor-grab" : ""}`}
        style={{
          backgroundColor: "var(--b-page)",
          backgroundImage:
            "radial-gradient(var(--b-pitch-200) 1px, transparent 1px)",
          backgroundSize: `${step}px ${step}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        {underlay}
        <World view={view} asleep={moving}>
          {children}
          <MarkLayer marks={marks} />
        </World>
        {markTool && (
          <DrawingLayer
            tool={markTool}
            view={view}
            pointAt={canvas.pointAt}
            paused={moving || pinching}
            onDraw={(mark) => onMarks((all) => [...all, mark])}
          />
        )}
      </div>
      {topBar && (
        <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2 pointer-events-auto [[data-capturing=true]_&]:hidden">
          {topBar}
        </div>
      )}
      <div className="absolute inset-x-2 bottom-3 @2xl:inset-x-3 pointer-events-none [[data-capturing=true]_&]:hidden">
        {notice && (
          <div className="mb-3 text-center">
            <span
              className="inline-block px-3 py-2 rounded-(--b-radius) text-xs font-medium"
              style={{
                background: "var(--b-header-bg)",
                color: "var(--b-header-fg)",
                border: "1px solid var(--b-header-border)",
              }}
            >
              {notice}
            </span>
          </div>
        )}
        <Toolbar
          tool={tool}
          onTool={onTool}
          marked={marks.length > 0}
          onUndo={() => onMarks((all) => all.slice(0, -1))}
          onClear={() => onMarks(() => [])}
          onPutInMessage={marks.length > 0 ? onPutMarksInMessage : undefined}
          zoom={view.zoom}
          onZoom={canvas.zoomTo}
        />
      </div>
    </div>
  );
}
