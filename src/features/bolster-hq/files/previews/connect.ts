import { loadTwice } from "../../lib/loadTwice";
import { type Passing, passing } from "../passing";
import { canDo } from "../types";
import { fileOf } from "../useFiles";
import { drawerOf } from "./kinds";

/** After someone's last change, or after they opened it. The file they are at comes
    first, and one that is saved every few seconds is not drawn every time. */
const LATER_MS = 4_000;

/**
 * Has a small picture made of every file that goes by here without one: when it is
 * uploaded, when it is changed, and for older ones when somebody opens them.
 *
 * Here, because this browser has the file already and has the programs to draw it. The
 * server would need those too, and one large PDF would hold up everybody. Only for who
 * may change the file, as the server takes it from no one else. When a tab is closed
 * right after a change, the next one who opens the file makes it.
 *
 * This is in HQ's first download, and therefore small. What draws comes when needed.
 */
export function connectPreviews() {
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();

  const make = async (what: Passing) => {
    // As it is at this moment, which is what the data belongs to.
    const file = "file" in what ? what.file : fileOf(what.id);
    if (!file || file.preview || file.trashed) return;
    if (!drawerOf(file) || !canDo(file, "editor")) return;
    const isNew = "file" in what && file.rev === 1;
    clearTimeout(waiting.get(file.id));
    const timer = setTimeout(
      async () => {
        waiting.delete(file.id);
        // Not loaded, or no connection. It has its icon.
        await loadTwice(() => import("./making"))
          .then(async ({ makePreview }) => {
            const data = await what.data;
            await makePreview(
              file,
              data && (data instanceof Blob ? data : new Blob([data])),
            );
          })
          .catch(() => {});
      },
      isNew ? 0 : LATER_MS,
    );
    waiting.set(file.id, timer);
  };

  const stop = passing.on((what) => void make(what));
  return () => {
    stop();
    for (const timer of waiting.values()) clearTimeout(timer);
  };
}
