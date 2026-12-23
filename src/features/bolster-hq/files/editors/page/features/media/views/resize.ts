import { el } from "../../inline/common/nodeView";
import "./resize.css";

interface ResizeOptions {
  /** What it does, for a mouse that rests on it and for screen readers. */
  label: string;
  className: string;
  /** Called once it is really dragged and not only pressed. */
  onStart: () => void;
  /** Called while it is dragged, with how far from where it was taken. */
  onMove: (by: { x: number; y: number }) => void;
  onEnd: () => void;
  /** Goes back to the size it had by itself. */
  onReset: () => void;
}

/** A hand that only clicks moves this much. */
const STILL = 3;

/** An edge to drag with a mouse or a finger. The size is saved once, when it is let
    go, and not a hundred times on the way. A click alone saves nothing, as it is half
    of the double click that goes back to the first size. */
export function resizeEdge(options: ResizeOptions): HTMLElement {
  const edge = el("div", `b-resize-edge ${options.className}`);
  edge.title = options.label;
  edge.dataset.ownEvents = "";
  edge.addEventListener("pointerdown", (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    edge.setPointerCapture(down.pointerId);
    let isDragged = false;
    const move = (e: PointerEvent) => {
      const by = { x: e.clientX - down.clientX, y: e.clientY - down.clientY };
      if (!isDragged && Math.hypot(by.x, by.y) < STILL) return;
      if (!isDragged) options.onStart();
      isDragged = true;
      options.onMove(by);
    };
    const end = () => {
      edge.removeEventListener("pointermove", move);
      edge.removeEventListener("pointerup", end);
      edge.removeEventListener("pointercancel", end);
      if (isDragged) options.onEnd();
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("pointerup", end);
    edge.addEventListener("pointercancel", end);
  });
  edge.addEventListener("dblclick", options.onReset);
  return edge;
}
