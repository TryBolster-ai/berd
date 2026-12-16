import { useState } from "react";

interface ResizeHandleProps {
  getStartWidth: () => number;
  onResize: (nextWidth: number) => void;
  onReset: () => void;
  direction?: "left" | "right";
  className?: string;
  title?: string;
}

export function ResizeHandle({
  getStartWidth,
  onResize,
  onReset,
  direction = "left",
  className = "",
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

  return (
    <hr
      aria-orientation="vertical"
      aria-label={title}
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
