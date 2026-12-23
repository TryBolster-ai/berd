/** Follows the pointer from where it went down until it is let go. */
export function pull(
  down: React.PointerEvent,
  {
    onMove,
    onEnd,
  }: {
    /** How far it is from where it started. */
    onMove: (x: number, y: number) => void;
    /** @param isDone false when it was given up with Escape */
    onEnd: (x: number, y: number, isDone: boolean) => void;
  },
) {
  if (down.button !== 0) return;
  down.preventDefault();
  const from = { x: down.clientX, y: down.clientY };
  let [x, y] = [0, 0];
  const move = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    [x, y] = [e.clientX - from.x, e.clientY - from.y];
    onMove(x, y);
  };
  const end = (isDone: boolean) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    onEnd(x, y, isDone);
  };
  const up = (e: PointerEvent) => e.pointerId === down.pointerId && end(true);
  const cancel = () => end(false);
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    end(false);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
}
