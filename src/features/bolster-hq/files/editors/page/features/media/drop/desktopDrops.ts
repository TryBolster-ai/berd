interface Point {
  x: number;
  y: number;
}
interface Watch {
  onOver: (at: Point | null) => void;
  onDrop: (files: File[], at: Point, lost: boolean) => void;
}

/**
 * The desktop app takes drops itself and tells the page afterwards, with positions in
 * pixels of the display and only the paths of the files. A folder cannot be read that
 * way.
 *
 * @param area takes only what is let go over it
 */
export function watchDesktopDrops(
  area: HTMLElement,
  { onOver, onDrop }: Watch,
): () => void {
  let stop: (() => void) | undefined;
  let isClosed = false;
  const read = async (path: string, toUrl: (path: string) => string) => {
    const res = await fetch(toUrl(path));
    if (!res.ok) throw new Error("unreadable");
    const data = await res.blob();
    const name = path.split(/[\\/]/).pop() || "File";
    return new File([data], name, { type: data.type });
  };
  void Promise.all([
    import("@tauri-apps/api/webview"),
    import("@tauri-apps/api/core"),
  ])
    .then(([{ getCurrentWebview }, { convertFileSrc }]) =>
      getCurrentWebview().onDragDropEvent(async ({ payload }) => {
        if (payload.type === "leave") return onOver(null);
        const at = {
          x: payload.position.x / window.devicePixelRatio,
          y: payload.position.y / window.devicePixelRatio,
        };
        const target = document.elementFromPoint(at.x, at.y);
        if (!target || !area.contains(target)) return onOver(null);
        if (payload.type !== "drop") return onOver(at);
        const results = await Promise.allSettled(
          payload.paths.map((p) =>
            read(p, (path) => convertFileSrc(path, "asset")),
          ),
        );
        const files = results.flatMap((r) =>
          r.status === "fulfilled" ? [r.value] : [],
        );
        onDrop(files, at, files.length < results.length);
      }),
    )
    .then((unlisten) => {
      if (isClosed) unlisten();
      else stop = unlisten;
    });
  return () => {
    isClosed = true;
    stop?.();
  };
}
