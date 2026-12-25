import { type PointerEvent, useEffect, useRef, useState } from "react";
import { around, type Point } from "./geometry";
import { MarkLayer, NOTE_STYLE } from "./MarkLayer";
import { isTooSmall, type Mark, type MarkTool } from "./marks";
import { toCanvas, type View } from "./view";
import { World } from "./World";

/** Lies over what is drawn on while the pen, box or note is on, and turns what the person
    does into marks. It is not there otherwise, so it never blocks what is under it. */
export function DrawingLayer({
  tool,
  view,
  pointAt,
  paused = false,
  isNumbered = false,
  onDraw,
}: {
  tool: MarkTool;
  view: View;
  pointAt: (e: { clientX: number; clientY: number }) => Point;
  /** The canvas is being moved. A line begun by the first of two fingers is dropped. */
  paused?: boolean;
  /** Comments are asked for elsewhere, so a press with the note is a point at once. On the
      canvas its words are typed on the spot, and it is nothing without them. */
  isNumbered?: boolean;
  onDraw: (mark: Mark) => void;
}) {
  const [points, setPoints] = useState<Point[]>([]);
  const [noteAt, setNoteAt] = useState<Point | null>(null);
  const scale = 1 / view.zoom;

  useEffect(() => {
    if (paused) setPoints([]);
  }, [paused]);

  const at = (e: PointerEvent) => toCanvas(view, pointAt(e));
  const drawn = (all: Point[]): Mark =>
    tool === "box"
      ? { kind: "box", box: around([all[0], all[all.length - 1]]), scale }
      : { kind: "pen", points: all, scale };

  const finish = (e: PointerEvent) => {
    if (!points.length) return;
    const mark = drawn([...points, at(e)]);
    setPoints([]);
    if (!isTooSmall(mark)) onDraw(mark);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drawing takes a pointer. Without one, people say the same in the message box
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above
    <div
      data-testid="drawing"
      className={`absolute inset-0 touch-none ${paused ? "pointer-events-none" : ""} ${tool === "note" && !isNumbered ? "cursor-text" : "cursor-crosshair"}`}
      onPointerDown={(e) => {
        if (e.button !== 0 || tool === "note" || paused) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setPoints([at(e)]);
      }}
      onPointerMove={(e) => {
        if (points.length) setPoints((all) => [...all, at(e)]);
      }}
      onPointerUp={finish}
      onPointerCancel={() => setPoints([])}
      // On click and not on the press, so that a note being typed is finished first.
      onClick={(e) => {
        if (tool !== "note" || e.target !== e.currentTarget) return;
        const at = toCanvas(view, pointAt(e));
        if (isNumbered) onDraw({ kind: "note", at, text: "", scale });
        else setNoteAt(at);
      }}
    >
      <World view={view}>
        {points.length > 0 && <MarkLayer marks={[drawn(points)]} />}
        {noteAt && (
          <NoteInput
            key={`${noteAt.x} ${noteAt.y}`}
            at={noteAt}
            scale={scale}
            onDone={(text) => {
              setNoteAt(null);
              if (text) onDraw({ kind: "note", at: noteAt, text, scale });
            }}
          />
        )}
      </World>
    </div>
  );
}

function NoteInput({
  at,
  scale,
  onDone,
}: {
  at: Point;
  scale: number;
  onDone: (text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dropped = useRef(false);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  return (
    <input
      ref={input}
      aria-label="Your note"
      placeholder="Type a note"
      maxLength={200}
      // Leaving it is the one way out, so that it is never kept twice.
      onKeyDown={(e) => {
        if (e.key === "Escape") dropped.current = true;
        if (
          e.key === "Escape" ||
          (e.key === "Enter" && !e.nativeEvent.isComposing)
        )
          e.currentTarget.blur();
      }}
      onBlur={(e) => onDone(dropped.current ? "" : e.target.value.trim())}
      className="absolute origin-top-left font-medium w-52 focus-override outline-none [box-shadow:none] placeholder:text-(--b-fixed-black) placeholder:opacity-60"
      style={{
        ...NOTE_STYLE,
        left: at.x,
        top: at.y,
        transform: `scale(${scale})`,
      }}
    />
  );
}
