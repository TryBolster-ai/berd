import { useCallback, useEffect, useRef, useState } from "react";
import { fileApi } from "@/features/bolster-hq/files/api";
import { openFileActions } from "@/features/bolster-hq/files/screen/useOpenFile";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { fileActions, fileOf } from "@/features/bolster-hq/files/useFiles";
import { onRealtime } from "@/features/bolster-hq/platform/realtime";
import { mergeText } from "../../features/inline/common/mergeText";

/* Long enough that a name is saved in words and not in letters. */
const SAVE_AFTER_MS = 400;

/** As the server keeps it, see cleanTitle in server/files/tree.mjs. */
const saved = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 300);

const show = (id: string, title: string) => {
  const file = fileOf(id);
  if (file && file.title !== title) fileActions.put({ ...file, title });
};

/**
 * The name of a page while it is typed. Every letter shows at once wherever HQ shows
 * the name, and it is saved after a short rest. What someone else types meanwhile is
 * put together with it.
 *
 * Without a connection it stays as typed and is saved when HQ is back.
 */
export function useTitle(file: HqFile) {
  const { id } = file;
  const [text, setText] = useState(file.title);
  const mine = useRef(file.title);
  /** The names the server has had since it last was as typed here. The last one is
      what the typing started from. One of these coming back is an answer that is late
      and not a change of someone else. */
  const known = useRef([file.title]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const isWaiting = useCallback(
    () => saved(mine.current) !== known.current.at(-1),
    [],
  );

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    if (!isWaiting()) return;
    const title = saved(mine.current);
    known.current.push(title);
    try {
      const now = await fileApi.update(id, { title });
      fileActions.put({ ...now, title: saved(mine.current) });
      if (!isWaiting()) known.current = [title];
    } catch (err) {
      known.current = known.current.filter((t) => t !== title);
      openFileActions.setSave("failed", (err as Error).message);
    }
  }, [id, isWaiting]);
  const saveSoon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(save, SAVE_AFTER_MS);
  }, [save]);

  const type = (next: string) => {
    mine.current = next;
    setText(next);
    show(id, saved(next));
    saveSoon();
  };

  useEffect(() => {
    const theirs = file.title;
    if (theirs === saved(mine.current)) return;
    if (!isWaiting()) {
      known.current = [theirs];
      mine.current = theirs;
      return setText(theirs);
    }
    if (!known.current.includes(theirs)) {
      mine.current = mergeText(
        known.current.at(-1) ?? "",
        mine.current,
        theirs,
      );
      known.current.push(theirs);
      setText(mine.current);
      saveSoon();
    }
    show(id, saved(mine.current));
  }, [file.title, id, saveSoon, isWaiting]);

  // Also when they go to another page or close the window right after typing.
  useEffect(() => {
    const leave = () => void save();
    document.addEventListener("visibilitychange", leave);
    const stop = onRealtime("connected", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      stop();
      leave();
    };
  }, [save]);

  /** What is typed now, also before it shows. */
  const read = useCallback(() => mine.current, []);
  return { text, read, type, save };
}
