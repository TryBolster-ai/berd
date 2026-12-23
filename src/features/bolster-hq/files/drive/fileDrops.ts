import { type RefObject, useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../../platform/bridge";
import { useFiles } from "../useFiles";
import type { Destination } from "./actions";
import { isInDrive, useDrag } from "./drag";
import { type Brought, readDrop } from "./dropped";
import { canDo } from "../types";
import { uploadTo } from "./uploads";
import { tellProblem } from "./tell";

/* Files and folders from the computer, let go over the Drive or the sidebar. */

const hasFiles = (e: DragEvent | React.DragEvent) =>
  Boolean(e.dataTransfer?.types.includes("Files"));

const LEFT_AFTER_MS = 100;

/** The folder that a drop here goes into, other than where it goes anyway. */
const folderUnder = (
  target: EventTarget,
  rest: Destination | null,
): string | null => {
  const id = (target as Element).closest<HTMLElement>("[data-drop-into]")
    ?.dataset.dropInto;
  const folder = id ? useFiles.getState().files[id] : undefined;
  if (!folder || folder.id === rest?.parentId) return null;
  return folder.kind === "folder" && canDo(folder, "editor") ? folder.id : null;
};

/**
 * Takes files dropped on a part of the screen, into the folder under the pointer or
 * else into `rest`.
 *
 * @param rest where they go outside a folder. Null takes them only on folders.
 */
export function useFileDrops(rest: Destination | null) {
  const [over, setOver] = useState(false);
  const leaving = useRef<number | undefined>(undefined);
  const end = () => {
    window.clearTimeout(leaving.current);
    setOver(false);
    useDrag.setState({ over: null });
  };
  return {
    /** Held over it, and not over one of its folders. */
    over,
    handlers: {
      // Going from one line to the next leaves the first. Only when nothing here is
      // under the pointer right after, it really left. Counting would go wrong when
      // a folder opens and the line under the pointer is gone.
      onDragLeave: (e: React.DragEvent) => {
        if (!hasFiles(e)) return;
        window.clearTimeout(leaving.current);
        leaving.current = window.setTimeout(end, LEFT_AFTER_MS);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!hasFiles(e)) return;
        const id = folderUnder(e.target, rest);
        if (!id && !rest) return;
        e.preventDefault();
        window.clearTimeout(leaving.current);
        e.dataTransfer.dropEffect = "copy";
        setOver(!id);
        const now = useDrag.getState().over;
        if ((now?.id ?? null) !== id)
          useDrag.setState({
            over: id
              ? { kind: "into", id, inDrive: isInDrive(e.target as Element) }
              : null,
          });
      },
      onDrop: (e: React.DragEvent) => {
        if (!hasFiles(e)) return;
        const id = folderUnder(e.target, rest);
        const to = id ? { parentId: id } : rest;
        end();
        if (!to) return;
        e.preventDefault();
        readDrop(e.dataTransfer)
          .then((brought) => uploadTo(brought, to))
          .catch(tellProblem);
      },
    },
  };
}

/** Next to a place that takes files, the browser would open the file in place of
    HQ. */
export function useIgnoreStrayDrops() {
  useEffect(() => {
    const ignore = (e: DragEvent) => {
      const inField = (e.target as Element).closest?.("input, textarea");
      if (!hasFiles(e) || e.defaultPrevented || inField) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);
}

/**
 * The desktop app takes drops itself and tells the page afterwards, with positions
 * that differ between displays. So they go into the folder that is open, never one
 * in the list. It gives only paths, and a folder cannot be read that way; the menu
 * has "Upload folder" for that.
 *
 * Which part of HQ gets them is agreed with chat/FileDrop.tsx: the one the person
 * works in, or else the first on the screen with data-file-drop.
 */
export function useDesktopDrops(
  root: RefObject<HTMLElement | null>,
  onFiles: (brought: Brought[]) => void,
) {
  const [over, setOver] = useState(false);
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(() => {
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
          const ending = payload.type === "leave" || payload.type === "drop";
          setOver(!ending && isTarget());
          if (payload.type !== "drop" || !isTarget()) return;
          const results = await Promise.allSettled(
            payload.paths.map(async (path) => {
              const res = await fetch(convertFileSrc(path, "asset"));
              if (!res.ok) throw new Error("unreadable");
              const data = await res.blob();
              const name = path.split(/[\\/]/).pop() || "File";
              return new File([data], name, { type: data.type });
            }),
          );
          const files = results.flatMap((r) =>
            r.status === "fulfilled" ? [{ path: [], file: r.value }] : [],
          );
          if (files.length) latest.current(files);
          if (files.length < results.length)
            tellProblem(
              new Error(
                "Some of that could not be read. For a folder, use New and then Upload folder",
              ),
            );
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
  }, [root]);
  return over;
}
