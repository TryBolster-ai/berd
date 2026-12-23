import { useEffect, useRef, useState } from "react";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { Popup } from "@/features/bolster-hq/files/ui/Menu";
import { cn } from "@/shared/lib/cn";
import { showPicture } from "../../features/inline/common/pictures";
import { dress } from "../ownPicture";
import { CoverChoices } from "./CoverChoices";
import { dragTo, pictureCover, readCover } from "./cover";

/** How far an arrow key moves the picture, in percent. */
const STEP = 5;

export function PageCover({
  file,
  readOnly,
}: {
  file: HqFile;
  readOnly: boolean;
}) {
  const cover = readCover(file.cover);
  const [isChoosing, setIsChoosing] = useState(false);
  /** Where the picture is while they move it. Null when they do not. */
  const [moved, setMoved] = useState<number | null>(null);
  const picture = useRef<HTMLImageElement>(null);
  const src = cover?.is === "picture" ? cover.src : null;

  useEffect(() => {
    const img = picture.current;
    if (!img || !src) return;
    img.removeAttribute("src");
    return showPicture(img, src);
  }, [src]);

  if (!cover) return null;
  const isMoving = moved !== null && src !== null;
  const button = "b-cover-button";
  return (
    <div
      className={cn(
        "b-cover",
        cover.is === "gradient" && `is-${cover.name}`,
        isMoving && "is-moving",
      )}
    >
      {src && (
        <img
          ref={picture}
          alt=""
          draggable={false}
          style={{
            objectPosition: `50% ${moved ?? (cover.is === "picture" ? cover.y : 50)}%`,
          }}
        />
      )}
      {isMoving && src && (
        <Mover
          y={moved}
          picture={picture}
          onMove={setMoved}
          onDone={(save) => {
            if (save) dress(file.id, { cover: pictureCover(src, moved) });
            setMoved(null);
          }}
        />
      )}
      {!readOnly && !isMoving && (
        <div className="b-cover-tools" data-open={isChoosing || undefined}>
          <Popup
            align="end"
            open={isChoosing}
            onOpenChange={setIsChoosing}
            trigger={
              <button type="button" className={button}>
                Change cover
              </button>
            }
          >
            <CoverChoices file={file} onDone={() => setIsChoosing(false)} />
          </Popup>
          {cover.is === "picture" && (
            <button
              type="button"
              className={button}
              onClick={() => setMoved(cover.y)}
            >
              Reposition
            </button>
          )}
          <button
            type="button"
            className={button}
            onClick={() => dress(file.id, { cover: null })}
          >
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Drag the picture up or down, or use the arrows. Enter keeps it and Escape does not.
 *
 * It is a button, as anywhere else beside the text a drag draws a box that selects
 * blocks, and as only fields and buttons get the focus when React shows them.
 */
function Mover({
  y,
  picture,
  onMove,
  onDone,
}: {
  y: number;
  picture: React.RefObject<HTMLImageElement | null>;
  onMove: (y: number) => void;
  onDone: (save: boolean) => void;
}) {
  const start = useRef<{ at: number; y: number } | null>(null);
  const sizes = () => {
    const img = picture.current;
    if (!img?.naturalWidth) return { picture: 0, band: 0 };
    return {
      picture: (img.naturalHeight / img.naturalWidth) * img.clientWidth,
      band: img.clientHeight,
    };
  };
  return (
    <>
      <button
        type="button"
        role="slider"
        aria-label="Position of the cover"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(y)}
        // biome-ignore lint/a11y/noAutofocus: they asked to move it
        autoFocus
        className="b-cover-mover"
        // Or a press would take the arrows away from it in Safari.
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { at: e.clientY, y };
        }}
        onPointerMove={(e) => {
          if (start.current)
            onMove(
              dragTo(start.current.y, e.clientY - start.current.at, sizes()),
            );
        }}
        onPointerUp={() => {
          start.current = null;
        }}
        onKeyDown={(e) => {
          const step = { ArrowUp: -STEP, ArrowDown: STEP }[e.key];
          if (step) onMove(Math.min(100, Math.max(0, y + step)));
          else if (e.key === "Enter") onDone(true);
          else if (e.key === "Escape") onDone(false);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <span className="b-cover-hint">Drag the picture to move it</span>
      </button>
      <div className="b-cover-tools" data-open>
        <button
          type="button"
          className="b-cover-button"
          onClick={() => onDone(true)}
        >
          Save position
        </button>
        <button
          type="button"
          className="b-cover-button"
          onClick={() => onDone(false)}
        >
          Cancel
        </button>
      </div>
    </>
  );
}
