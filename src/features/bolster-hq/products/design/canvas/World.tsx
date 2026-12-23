import type { CSSProperties, ReactNode } from "react";
import type { Box } from "./geometry";
import type { View } from "./view";

/** Draws what is in it in canvas coordinates. */
export function World({
  view,
  asleep = false,
  children,
}: {
  view: View;
  /** Nothing in it takes a press, so that every press moves the canvas or draws. */
  asleep?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`absolute left-0 top-0 origin-top-left ${asleep ? "pointer-events-none [&_*]:pointer-events-none" : ""}`}
      style={{
        transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
      }}
    >
      {children}
    </div>
  );
}

export const placed = ({ x, y, width, height }: Box): CSSProperties => ({
  position: "absolute",
  left: x,
  top: y,
  width,
  height,
});
