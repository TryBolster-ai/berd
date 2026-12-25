import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Box, Point } from "../../../markup/geometry";
import {
  bringIntoView,
  fitTo,
  moveBy,
  START,
  type Size,
  type View,
  zoomAt,
} from "../../../markup/view";

/** What Safari, and so HQ's Mac app, sends for a pinch on a trackpad. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: 60, y: 0 },
  ArrowRight: { x: -60, y: 0 },
  ArrowUp: { x: 0, y: 60 },
  ArrowDown: { x: 0, y: -60 },
};

/* Space moves the canvas, but it also types a space and presses what someone reached with
   Tab. Those come first, also in what stands beside the canvas. */
const spaceIsTaken = (e: globalThis.KeyboardEvent) =>
  e.defaultPrevented ||
  (e.target instanceof Element &&
    e.target.matches(
      "input, textarea, select, [contenteditable='true'], :is(button, summary, [role='button']):focus-visible",
    ));

/** Moving and zooming the canvas: by wheel, trackpad, two fingers, dragging, the space
    bar and the arrow keys. It knows nothing about what is on the canvas.

    The space bar is the canvas's only while the pointer or the keyboard is in it. It used
    to take it from the whole window, and beside a conversation it would then no longer
    scroll what was said. */
export function useCanvasView(onEmptyPress: () => void) {
  const viewport = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const isPointerIn = useRef(false);
  const [view, setView] = useState<View>(START);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pinching, setPinching] = useState(false);
  const fingers = useRef(new Map<number, Point>());
  const drag = useRef<{ from: Point; last: Point } | null>(null);

  const pointAt = useCallback(
    ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
      const rect = viewport.current?.getBoundingClientRect();
      return {
        x: clientX - (rect?.left ?? 0),
        y: clientY - (rect?.top ?? 0),
      };
    },
    [],
  );
  const size = useCallback((): Size => {
    const rect = viewport.current?.getBoundingClientRect();
    return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
  }, []);

  /* The listeners come and go with the element. A product starts without screens and so
     without a canvas, and listening once when the page opened missed the canvas that
     came with the first screen: the wheel did nothing, and a pinch zoomed all of HQ. */
  const listen = useCallback(
    (el: HTMLDivElement) => {
      viewport.current = el;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        // A wheel that counts in lines moves about 16 pixels for each.
        const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
        // Browsers report a pinch on a trackpad as a wheel with ctrl held.
        if (e.ctrlKey || e.metaKey)
          setView((v) =>
            zoomAt(v, v.zoom * Math.exp(-e.deltaY * unit * 0.004), pointAt(e)),
          );
        else
          setView((v) =>
            moveBy(v, { x: -e.deltaX * unit, y: -e.deltaY * unit }),
          );
      };
      let scale = 1;
      const onGesture = (event: Event) => {
        event.preventDefault();
        const e = event as GestureEvent;
        // Fingers on a screen are followed as pointers, and must not count twice.
        if (fingers.current.size) return;
        const by = e.type === "gesturestart" ? 1 : e.scale / scale;
        scale = e.scale;
        setView((v) => zoomAt(v, v.zoom * by, pointAt(e)));
      };
      el.addEventListener("wheel", onWheel, { passive: false });
      el.addEventListener("gesturestart", onGesture);
      el.addEventListener("gesturechange", onGesture);
      return () => {
        viewport.current = null;
        el.removeEventListener("wheel", onWheel);
        el.removeEventListener("gesturestart", onGesture);
        el.removeEventListener("gesturechange", onGesture);
      };
    },
    [pointAt],
  );

  useEffect(() => {
    // Whoever gets the press keeps it until it ends, wherever the pointer goes meanwhile.
    let isOurs = false;
    const onDown = (e: globalThis.KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (!e.repeat)
        isOurs =
          !spaceIsTaken(e) &&
          (isPointerIn.current ||
            Boolean(area.current?.contains(e.target as Node | null)));
      if (!isOurs) return;
      e.preventDefault();
      setSpaceHeld(true);
    };
    const onUp = (e: globalThis.KeyboardEvent) => {
      if (e.code === "Space") setSpaceHeld(false);
    };
    const onLeave = () => setSpaceHeld(false);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onLeave);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onLeave);
    };
  }, []);

  const onPointerDownCapture = (e: PointerEvent<HTMLDivElement>) => {
    const at = pointAt(e);
    if (e.pointerType === "touch") {
      fingers.current.set(e.pointerId, at);
      if (fingers.current.size > 1) {
        drag.current = null;
        setDragging(false);
        setPinching(true);
        return;
      }
    }
    // Whatever stands on the canvas keeps its own presses. While the hand is on, nothing
    // on it takes any, so every press arrives here.
    const empty = e.button === 0 && e.target === e.currentTarget;
    if (!empty && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { from: at, last: at };
    setDragging(true);
  };

  const onPointerMoveCapture = (e: PointerEvent<HTMLDivElement>) => {
    const at = pointAt(e);
    const before = fingers.current.get(e.pointerId);
    if (before) {
      const other = [...fingers.current].find(
        ([id]) => id !== e.pointerId,
      )?.[1];
      fingers.current.set(e.pointerId, at);
      if (other) {
        const middle = (a: Point) => ({
          x: (a.x + other.x) / 2,
          y: (a.y + other.y) / 2,
        });
        const apart = (a: Point) =>
          Math.max(1, Math.hypot(a.x - other.x, a.y - other.y));
        const from = middle(before);
        const to = middle(at);
        setView((v) =>
          moveBy(zoomAt(v, (v.zoom * apart(at)) / apart(before), from), {
            x: to.x - from.x,
            y: to.y - from.y,
          }),
        );
        return;
      }
    }
    const { current } = drag;
    if (!current) return;
    const by = { x: at.x - current.last.x, y: at.y - current.last.y };
    current.last = at;
    setView((v) => moveBy(v, by));
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size < 2) setPinching(false);
    const { current } = drag;
    if (!current) return;
    drag.current = null;
    setDragging(false);
    const { from, last } = current;
    const still = Math.hypot(last.x - from.x, last.y - from.y) < 4;
    if (e.type === "pointerup" && still) onEmptyPress();
  };

  return {
    viewport,
    view,
    size,
    pointAt,
    spaceHeld,
    dragging,
    pinching,
    zoomTo: (zoom: number) => {
      const { width, height } = size();
      setView((v) => zoomAt(v, zoom, { x: width / 2, y: height / 2 }));
    },
    show: useCallback(
      (box: Box) => setView((v) => bringIntoView(v, box, size())),
      [size],
    ),
    lookCloser: useCallback((box: Box) => setView(fitTo(box, size())), [size]),
    /** For the element that holds the canvas and its tools. */
    areaProps: {
      ref: area,
      onPointerEnter: () => {
        isPointerIn.current = true;
      },
      onPointerLeave: () => {
        isPointerIn.current = false;
      },
    },
    /** For the element the canvas is seen through. */
    viewportProps: {
      ref: listen,
      onPointerDownCapture,
      onPointerMoveCapture,
      onPointerUpCapture: onPointerEnd,
      onPointerCancelCapture: onPointerEnd,
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
        const by = ARROWS[e.key];
        if (!by || e.target !== e.currentTarget) return;
        e.preventDefault();
        setView((v) => moveBy(v, by));
      },
      /* The canvas never scrolls. Browsers scroll it all the same to show a button that
         Tab reached, so that becomes a move and the button still comes into view. */
      onScroll: () => {
        const el = viewport.current;
        if (!el) return;
        const by = { x: -el.scrollLeft, y: -el.scrollTop };
        el.scrollLeft = 0;
        el.scrollTop = 0;
        setView((v) => moveBy(v, by));
      },
    },
  };
}
