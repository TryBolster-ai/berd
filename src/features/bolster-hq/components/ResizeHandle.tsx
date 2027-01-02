import { useState } from "react";

/** How far one press of an arrow key moves it. Enough to see, and a few presses to where it
    should be. */
const STEP = 24;

interface ResizeHandleProps {
  /** How wide it is now, or how tall with `up`. */
  getSize: () => number;
  onResize: (next: number) => void;
  onReset: () => void;
  direction?: "left" | "right" | "up";
  className?: string;
  /** What it makes larger, for people who hear it. The title only says what a mouse does. */
  label: string;
  title?: string;
}

/** The edge between two parts of the window. It is dragged, or reached with Tab and moved with
    the arrow keys. Enter does what a double click does. It used to need a mouse. Whoever
    uses it decides how small and how large it gets.
    @param direction `left` when it stands at the right end of what it makes wider, `right`
      at the left end, and `up` on top of what it makes taller */
export function ResizeHandle({
  getSize,
  onResize,
  onReset,
  direction = "left",
  className = "",
  label,
  title = "Drag to resize (double-click to reset)",
}: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);
  const isUp = direction === "up";

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setDragging(true);
    const start = isUp ? e.clientY : e.clientX;
    const before = getSize();

    const onMove = (ev: PointerEvent) => {
      const by = (isUp ? ev.clientY : ev.clientX) - start;
      onResize(direction === "left" ? before + by : before - by);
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
    const [less, more] = isUp
      ? ["ArrowDown", "ArrowUp"]
      : direction === "left"
        ? ["ArrowLeft", "ArrowRight"]
        : ["ArrowRight", "ArrowLeft"];
    if (key !== less && key !== more && key !== "Enter") return;
    e.preventDefault();
    if (key === "Enter") return onReset();
    onResize(getSize() + (key === more ? STEP : -STEP));
  };

  const size = Math.round(getSize());
  return (
    <hr
      aria-orientation={isUp ? "horizontal" : "vertical"}
      aria-label={label}
      aria-valuenow={size}
      aria-valuetext={`${size} pixels ${isUp ? "tall" : "wide"}`}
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
