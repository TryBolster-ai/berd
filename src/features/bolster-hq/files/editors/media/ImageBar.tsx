import { IconButton } from "../../screen/FileHeader";
import type { Size } from "./camera";
import type { useCamera } from "./useCamera";

export function ImageBar({
  percent,
  size,
  fits,
  dark,
  choosing,
  actions,
  onBackdrop,
  onChoose,
}: {
  percent: number;
  size: Size | null;
  fits: boolean;
  dark: boolean;
  choosing: boolean;
  actions: ReturnType<typeof useCamera>["actions"];
  onBackdrop: () => void;
  /** Null for people who may not comment. */
  onChoose: (() => void) | null;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Picture"
      className="b-card absolute bottom-4 left-1/2 -translate-x-1/2 max-w-[calc(100%-1rem)] flex items-center gap-0.5 p-1"
      style={{ boxShadow: "var(--b-shadow-md)" }}
    >
      <IconButton icon="zoomOut" label="Zoom out" onClick={actions.further} />
      <button
        type="button"
        onClick={() => actions.zoom(1)}
        title="Actual size"
        aria-label={`${percent}%. Show at actual size`}
        className="w-14 py-1.5 text-xs text-center tabular-nums rounded-(--b-radius-control) b-hover-btn"
      >
        {percent}%
      </button>
      <IconButton icon="zoomIn" label="Zoom in" onClick={actions.closer} />
      <Line />
      <IconButton
        icon="expand"
        label="Show all of it"
        on={fits}
        onClick={actions.fit}
      />
      <IconButton icon="redo" label="Turn the view" onClick={actions.turn} />
      <IconButton
        icon={dark ? "sun" : "moon"}
        label={dark ? "Light background" : "Dark background"}
        onClick={onBackdrop}
      />
      {onChoose && (
        <>
          <Line />
          <IconButton
            icon="message"
            label="Comment on a spot"
            on={choosing}
            onClick={onChoose}
          />
        </>
      )}
      {size && (
        <span
          className="hidden sm:inline pl-2 pr-3 text-xs whitespace-nowrap tabular-nums"
          style={{ color: "var(--b-pitch-600)" }}
        >
          {size.width} × {size.height}
        </span>
      )}
    </div>
  );
}

const Line = () => (
  <span
    className="w-px h-5 mx-1"
    style={{ background: "var(--b-line-card)" }}
  />
);
