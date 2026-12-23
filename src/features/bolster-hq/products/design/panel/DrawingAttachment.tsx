import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { Muted } from "../../parts";
import type { Pointed } from "../canvas/marks";

/** What goes with the next message: the picture as it will be sent, and what HQ
    understood each mark to point at, so that a wrong guess is seen before it goes. */
export function DrawingAttachment({
  marks,
  draw,
  onClear,
}: {
  marks: Pointed[];
  /** Makes a small version of the picture. A new one each time it would look different. */
  draw: () => Promise<Blob>;
  onClear: () => void;
}) {
  const preview = usePreview(draw);
  return (
    <div className="flex gap-3">
      <div
        className="w-28 h-24 shrink-0 grid place-items-center overflow-hidden rounded-(--b-radius-control)"
        style={{
          background: "var(--b-page)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        {preview ? (
          <img
            src={preview}
            alt="Your drawing"
            className="max-w-full max-h-full"
          />
        ) : (
          <Muted className="px-2 text-center">
            {preview === null ? "No picture to show" : "Drawing…"}
          </Muted>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Your drawing
          </p>
          <button
            type="button"
            onClick={onClear}
            aria-label="Remove your drawing"
            className="p-1 -mt-1 -mr-1 rounded-(--b-radius-control) b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="x" className="w-3 h-3" />
          </button>
        </div>
        <ul className="mt-1 max-h-28 overflow-y-auto b-scroll space-y-1.5 text-xs break-words">
          {marks.map((mark, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two marks can read the same
            <li key={i} style={{ color: "var(--b-pitch)" }}>
              <span className="block font-medium">{mark.about}</span>
              {mark.says}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** "" until the first one is there, null when it cannot be made. The last one stays
    while a newer one is made, and moving the canvas makes one only when it stops. */
function usePreview(draw: () => Promise<Blob>) {
  const [url, setUrl] = useState<string | null>("");
  const made = useRef("");
  useEffect(() => {
    let old = false;
    const timer = setTimeout(async () => {
      const blob = await draw().catch(() => null);
      if (old) return;
      URL.revokeObjectURL(made.current);
      made.current = blob ? URL.createObjectURL(blob) : "";
      setUrl(made.current || null);
    }, 400);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [draw]);
  useEffect(() => () => URL.revokeObjectURL(made.current), []);
  return url;
}
