import { type PointerEvent, useEffect, useRef, useState } from "react";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { openFileActions } from "../../screen/useOpenFile";
import { type HqFile, titleOf } from "../../types";
import { useShortcuts } from "../useShortcuts";
import { placeIn, type Size } from "./camera";
import { ImageBar } from "./ImageBar";
import { useCamera } from "./useCamera";

/** A place in a picture that someone commented on, from 0 to 1 each way. */
interface SpotAnchor {
  spot: { x: number; y: number };
}
const isSpot = (v: unknown): v is SpotAnchor =>
  typeof (v as SpotAnchor | null)?.spot?.x === "number" &&
  typeof (v as SpotAnchor).spot.y === "number";

const LIT_MS = 2_500;
/** From here on people want to see the pixels themselves. */
const PIXELS_FROM = 4;

const BACKDROPS = { light: "#f7f6f3", dark: "#141213" };

/** A picture that can be zoomed, moved and turned. An SVG is only ever shown this
    way, as an image, where its scripts do not run. */
export function ImageView({
  file,
  url,
  isOpenFile,
  canComment,
  onFailed,
}: {
  file: HqFile;
  url: string;
  isOpenFile: boolean;
  canComment: boolean;
  onFailed: () => void;
}) {
  const theme = useBolsterHqStore((s) =>
    s.theme === "dark" ? "dark" : "light",
  );
  /** A white logo needs a dark backdrop, whatever theme HQ is in. */
  const [other, setOther] = useState(false);
  const backdrop = (theme === "dark") !== other ? "dark" : "light";
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [lit, setLit] = useState<SpotAnchor["spot"] | null>(null);
  const grows = file.ext === "svg";
  const { camera, room, fits, actions, onKey } = useCamera(
    frame,
    size,
    grows,
    choosing,
  );

  useShortcuts(frame, (key, mod) => {
    if (mod) return false;
    if (key !== "Escape") return onKey(key);
    setChoosing(false);
    return choosing;
  });

  useEffect(() => {
    if (!isOpenFile) return;
    let timer: ReturnType<typeof setTimeout>;
    const stop = openFileActions.register({
      goTo(anchor) {
        if (!isSpot(anchor)) return;
        actions.fit();
        setLit(anchor.spot);
        clearTimeout(timer);
        timer = setTimeout(() => setLit(null), LIT_MS);
      },
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [actions, isOpenFile]);

  const choose = (e: PointerEvent) => {
    if (!choosing || !size) return;
    const box = e.currentTarget.getBoundingClientRect();
    const spot = placeIn(size, camera, {
      x: e.clientX - box.left - box.width / 2,
      y: e.clientY - box.top - box.height / 2,
    });
    if (!spot) return;
    setChoosing(false);
    setLit(spot);
    openFileActions.startComment({
      text: "A spot in the picture",
      anchor: { spot } satisfies SpotAnchor,
    });
  };

  const movable =
    size !== null &&
    (camera.turns % 2 ? size.height : size.width) * camera.scale > room.width;

  return (
    <div className="h-full relative" style={{ colorScheme: backdrop }}>
      <div
        ref={frame}
        role="application"
        aria-label={`${titleOf(file)}. Plus and minus zoom, the arrows move it, 0 shows all of it`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: it is moved with the keyboard
        tabIndex={0}
        onPointerDown={choose}
        // The ring of Berd's own focus style falls outside and is cut off.
        className="focus-override absolute inset-0 overflow-hidden outline-none touch-none select-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-(--b-focus) focus-visible:after:pointer-events-none"
        style={{
          background: BACKDROPS[backdrop],
          cursor: choosing ? "crosshair" : movable ? "grab" : undefined,
        }}
      >
        <div
          className="absolute left-1/2 top-1/2"
          style={{
            width: size?.width,
            height: size?.height,
            transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px) scale(${camera.scale}) rotate(${camera.turns * 90}deg)`,
            // Its size is not known until it has loaded.
            visibility: size ? undefined : "hidden",
          }}
        >
          <img
            src={url}
            alt={titleOf(file)}
            draggable={false}
            onError={onFailed}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
              // An SVG may not say how large it is.
              setSize({
                width: naturalWidth || 800,
                height: naturalHeight || 600,
              })
            }
            className="block max-w-none w-full h-full"
            style={{
              imageRendering:
                camera.scale >= PIXELS_FROM && !grows ? "pixelated" : undefined,
            }}
          />
          {lit && (
            <span
              className="absolute w-9 h-9 rounded-full"
              style={{
                left: `${lit.x * 100}%`,
                top: `${lit.y * 100}%`,
                // Always the same size on screen.
                transform: `translate(-50%, -50%) scale(${1 / camera.scale})`,
                border: "3px solid var(--b-focus)",
                boxShadow: "0 0 0 2px #fff, inset 0 0 0 2px #fff",
              }}
            />
          )}
        </div>
      </div>
      {choosing && (
        <p
          role="status"
          className="absolute top-4 left-1/2 -translate-x-1/2 b-card px-3 py-2 text-sm whitespace-nowrap"
          style={{ boxShadow: "var(--b-shadow-md)" }}
        >
          Click where your comment is about
        </p>
      )}
      <ImageBar
        percent={Math.round(camera.scale * 100)}
        // An SVG has no size of its own.
        size={grows ? null : size}
        fits={fits}
        dark={backdrop === "dark"}
        choosing={choosing}
        actions={actions}
        onBackdrop={() => setOther(!other)}
        onChoose={canComment ? () => setChoosing(!choosing) : null}
      />
    </div>
  );
}
