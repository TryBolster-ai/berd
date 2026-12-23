import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import {
  type Camera,
  fitScale,
  keepInFrame,
  type Size,
  zoomTo,
} from "./camera";

const STEP = 1.25;
const NUDGE = 60;

/** A mouse wheel jumps, and there it zooms. Two fingers on a trackpad glide, and
    there they move the picture and pinching zooms, as in every map. */
const isMouseWheel = (e: WheelEvent) =>
  e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 80);

/**
 * Zooming, moving and turning a picture with the mouse, a trackpad, fingers and keys.
 * Until they zoom, it fits, also after the window changes size.
 *
 * @param held the pointer does something else for now, such as choosing a spot
 */
export function useCamera(
  frame: RefObject<HTMLElement | null>,
  picture: Size | null,
  grows: boolean,
  held: boolean,
) {
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  /** Null while it fits. */
  const [own, setOwn] = useState<Omit<Camera, "turns"> | null>(null);
  const [turns, setTurns] = useState(0);

  useEffect(() => {
    if (!frame.current) return;
    const sizes = new ResizeObserver(([{ contentRect }]) =>
      setRoom({ width: contentRect.width, height: contentRect.height }),
    );
    sizes.observe(frame.current);
    return () => sizes.disconnect();
  }, [frame]);

  const fit = picture ? fitScale(picture, room, turns, grows) : 1;
  const camera = useMemo<Camera>(() => {
    const now = { ...(own ?? { scale: fit, x: 0, y: 0 }), turns };
    return picture ? keepInFrame(now, picture, room) : now;
  }, [own, fit, turns, picture, room]);

  const state = useRef({ camera, fit, held });
  state.current = { camera, fit, held };

  const actions = useMemo(() => {
    const set = (next: Camera) => {
      state.current.camera = next;
      setOwn({ scale: next.scale, x: next.x, y: next.y });
    };
    const zoom = (scale: number, at = { x: 0, y: 0 }) =>
      set(zoomTo(state.current.camera, scale, at, state.current.fit));
    return {
      zoom,
      closer: () => zoom(state.current.camera.scale * STEP),
      further: () => zoom(state.current.camera.scale / STEP),
      fit: () => setOwn(null),
      move(x: number, y: number) {
        const now = state.current.camera;
        set({ ...now, x: now.x + x, y: now.y + y });
      },
      /** Puts a part of the picture in the middle. */
      center(x: number, y: number) {
        set({ ...state.current.camera, x, y });
      },
      turn() {
        setTurns((n) => (n + 1) % 4);
        setOwn(null);
      },
    };
  }, []);

  // Not with React, whose wheel events cannot stop the page from zooming.
  useEffect(() => {
    const element = frame.current;
    if (!element || !picture) return;
    const { zoom, move } = actions;
    const from = (e: { clientX: number; clientY: number }) => {
      const box = element.getBoundingClientRect();
      return {
        x: e.clientX - box.left - box.width / 2,
        y: e.clientY - box.top - box.height / 2,
      };
    };
    const scaleBy = (by: number, at: { x: number; y: number }) =>
      zoom(state.current.camera.scale * by, at);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) scaleBy(Math.exp(-e.deltaY / 100), from(e));
      else if (isMouseWheel(e))
        scaleBy(e.deltaY < 0 ? STEP : 1 / STEP, from(e));
      else move(-e.deltaX, -e.deltaY);
    };

    const fingers = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return {
        size: Math.hypot(a.x - b.x, a.y - b.y),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      };
    };
    const onDown = (e: PointerEvent) => {
      if (state.current.held || e.button !== 0) return;
      fingers.set(e.pointerId, from(e));
      element.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      const before = fingers.get(e.pointerId);
      if (!before) return;
      const now = from(e);
      if (fingers.size === 1) {
        fingers.set(e.pointerId, now);
        return move(now.x - before.x, now.y - before.y);
      }
      const was = spread();
      fingers.set(e.pointerId, now);
      const is = spread();
      move(is.x - was.x, is.y - was.y);
      if (was.size > 0) scaleBy(is.size / was.size, is);
    };
    const onUp = (e: PointerEvent) => fingers.delete(e.pointerId);
    const onDouble = (e: MouseEvent) => {
      if (state.current.held) return;
      const { camera: now, fit: fits } = state.current;
      if (Math.abs(now.scale - fits) > 0.001) actions.fit();
      else zoom(fits < 1 ? 1 : fits * 2, from(e));
    };

    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", onUp);
    element.addEventListener("pointercancel", onUp);
    element.addEventListener("dblclick", onDouble);
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", onUp);
      element.removeEventListener("pointercancel", onUp);
      element.removeEventListener("dblclick", onDouble);
    };
  }, [frame, picture, actions]);

  /** True when the key did something. */
  const onKey = (key: string): boolean => {
    const keys: Record<string, () => void> = {
      "+": actions.closer,
      "=": actions.closer,
      "-": actions.further,
      "0": actions.fit,
      "1": () => actions.zoom(1),
      r: actions.turn,
      ArrowLeft: () => actions.move(NUDGE, 0),
      ArrowRight: () => actions.move(-NUDGE, 0),
      ArrowUp: () => actions.move(0, NUDGE),
      ArrowDown: () => actions.move(0, -NUDGE),
    };
    keys[key]?.();
    return key in keys;
  };

  return { camera, room, fits: own === null, actions, onKey };
}
