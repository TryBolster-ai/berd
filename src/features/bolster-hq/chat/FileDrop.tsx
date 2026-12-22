import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { isTauriRuntime } from "../platform/bridge";

/** Accepts files dropped anywhere on a conversation, not only on its text box. */
export function FileDrop({
  onFiles,
  className,
  children,
}: {
  onFiles: (files: File[]) => void;
  className?: string;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // Moving onto a child also leaves the parent, so entries are counted.
  const depth = useRef(0);
  const hasFiles = (e: React.DragEvent) =>
    e.dataTransfer.types.includes("Files");
  const end = () => {
    depth.current = 0;
    setOver(false);
  };
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(
    () => watchDesktopDrops(root, setOver, (f) => latest.current(f)),
    [],
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the attach button does the same by keyboard
    <div
      ref={root}
      data-file-drop
      className={`relative ${className ?? ""}`}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        depth.current += 1;
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        depth.current -= 1;
        if (depth.current <= 0) end();
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      // Before the text box, which would paste the file's name.
      onDropCapture={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        end();
        onFiles([...e.dataTransfer.files]);
      }}
    >
      {children}
      {over && <div className="b-drop-target b-h">Drop files to attach</div>}
    </div>
  );
}

/* The desktop app takes file drops itself and tells the page afterwards, in screen
   positions that differ between displays. So a drop goes to the side the person is
   writing in, a thread or the conversation, and to the conversation otherwise. */
function watchDesktopDrops(
  root: React.RefObject<HTMLElement | null>,
  setOver: (over: boolean) => void,
  onFiles: (files: File[]) => void,
) {
  if (!isTauriRuntime()) return;
  let stop: (() => void) | undefined;
  let closed = false;
  const isTarget = () =>
    root.current ===
    (document.activeElement?.closest("[data-file-drop]") ??
      document.querySelector("[data-file-drop]"));
  void Promise.all([
    import("@tauri-apps/api/webview"),
    import("@tauri-apps/api/core"),
  ])
    .then(([{ getCurrentWebview }, { convertFileSrc }]) =>
      getCurrentWebview().onDragDropEvent(async ({ payload }) => {
        if (payload.type === "leave" || payload.type === "drop") setOver(false);
        else setOver(isTarget());
        if (payload.type !== "drop" || !isTarget()) return;
        try {
          onFiles(
            await Promise.all(
              payload.paths.map(async (path) => {
                const res = await fetch(convertFileSrc(path, "asset"));
                if (!res.ok) throw new Error("unreadable");
                const data = await res.blob();
                return new File([data], path.split(/[\\/]/).pop() || "File", {
                  type: data.type,
                });
              }),
            ),
          );
        } catch {
          toast.error("Those files could not be read. Try the attach button.");
        }
      }),
    )
    .then((unlisten) => {
      if (closed) unlisten();
      else stop = unlisten;
    });
  return () => {
    closed = true;
    stop?.();
  };
}
