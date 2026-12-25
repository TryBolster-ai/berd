import { useState } from "react";

/** How far one press of an arrow key moves it. Enough to see, and a few presses to where it
    should be. */
const STEP = 24;

interface ResizeHandleProps {
  getStartWidth: () => number;
  onResize: (nextWidth: number) => void;
  onReset: () => void;
  direction?: "left" | "right";
  className?: string;
  /** What it makes wider, for people who hear it. The title only says what a mouse does. */
  label: string;
  title?: string;
}

/** The edge between two parts of the window. It is dragged, or reached with Tab and moved with
    the arrow keys. Enter does what a double click does. It used to need a mouse. Whoever
    uses it decides how narrow and how wide it gets.
    @param direction `left` when it stands at the right end of what it makes wider */
export function ResizeHandle({
  getStartWidth,
  onResize,
  onReset,
  direction = "left",
  className = "",
  label,
  title = "Drag to resize (double-click to reset)",
}: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setDragging(true);
    const startX = e.clientX;
    const startWidth = getStartWidth();

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const next = direction === "left" ? startWidth + dx : startWidth - dx;
      onResize(next);
    };
    const onUp = () => {
      setDragging(false);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };

    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const { key } = e;
    if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Enter") return;
    e.preventDefault();
    if (key === "Enter") return onReset();
    const isWider = (key === "ArrowRight") === (direction === "left");
    onResize(getStartWidth() + (isWider ? STEP : -STEP));
  };

  const width = Math.round(getStartWidth());
  return (
    <hr
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuetext={`${width} pixels wide`}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      data-dragging={dragging}
      onPointerDown={(e) =>
        handlePointerDown(e as unknown as React.PointerEvent<HTMLDivElement>)
      }
      onDoubleClick={onReset}
      title={title}
      className={`b-resize-handle border-0 h-auto self-stretch ${className}`}
    />
  );
}
