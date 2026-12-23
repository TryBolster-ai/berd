import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { fileApi } from "../api";
import { fileOf } from "../useFiles";
import type { EditorProps } from "./registry";
import { finishLater, whenFinished } from "./leaving";
import { createPauses, isRefusal } from "./refusal";
import { showNothingToSave } from "./saveState";
import { createSaver, type Saver } from "./saving";

interface Options<Content> extends EditorProps {
  /** Makes of the bytes what the editor shows. */
  open: (blob: Blob) => Content | Promise<Content>;
  /** Puts it on screen: at first, and when someone else saved while nothing here was
      waiting. Has to be done when it returns. What they type after that counts as a
      change to the new content, and before that as one that is kept. */
  show: (content: Content) => void;
  /** The whole file as it is on screen, to save it. */
  read: () => Blob | Uint8Array | Promise<Blob | Uint8Array>;
}

/**
 * Loads an open file for editors of whole files, and keeps it as it is on the server.
 *
 * What this person changes is saved through `changed`, and what is left when the
 * editor closes is saved after that.
 */
export function useFileBytes<Content>({
  file,
  version,
  readOnly,
  open,
  show,
  read,
}: Options<Content>) {
  const [problem, setProblem] = useState<string | null>(null);
  /** The save on screen, or a newer one. */
  const [shown, setShown] = useState<number | null>(null);
  /** Set while the person has to choose between two versions. */
  const [conflict, setConflict] = useState<Saver | null>(null);
  const saver = useRef<Saver | null>(null);
  const load = useRef(() => {});
  const opened = useRef(file);
  opened.current = file;
  const editor = useRef({ open, show, read });
  editor.current = { open, show, read };
  const versionId = version?.id;

  // Not a plain effect: those end after the editor inside is gone, and what is not
  // saved yet has to be read from it.
  useLayoutEffect(() => {
    const { id } = opened.current;
    const stop = new AbortController();
    let busy = false;
    let again = false;
    let later: ReturnType<typeof setTimeout> | undefined;
    const pauses = createPauses();

    const start = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      clearTimeout(later);
      try {
        do {
          again = false;
          await whenFinished(id);
          // Asked first: the bytes may then be newer than this, but never older.
          const { rev } = fileOf(id) ?? opened.current;
          const content = await editor.current.open(
            await fileApi.bytes(id, versionId, stop.signal),
          );
          if (stop.signal.aborted) return;
          // They changed something while this was on its way.
          if (saver.current?.isWaiting()) saver.current.heard(rev);
          else {
            if (saver.current) saver.current.loaded(rev);
            else showNothingToSave(id);
            editor.current.show(content);
            setShown(rev);
          }
          setProblem(null);
          pauses.reset();
        } while (again);
      } catch (err) {
        if (stop.signal.aborted) return;
        setProblem((err as Error).message);
        // By itself, because someone who sees an earlier save is not asked.
        if (!isRefusal(err)) later = setTimeout(start, pauses.next());
      } finally {
        busy = false;
      }
    };
    load.current = () => void start();

    const mine = readOnly
      ? null
      : createSaver({
          file: opened.current,
          read: () => editor.current.read(),
          onConflict: () => setConflict(saver.current),
          onNewer: () => void start(),
        });
    saver.current = mine;
    void start();
    return () => {
      stop.abort();
      clearTimeout(later);
      saver.current = null;
      setConflict(null);
      if (mine) finishLater(id, mine.close());
    };
  }, [versionId, readOnly]);

  const { rev } = file;
  useEffect(() => {
    if (saver.current) saver.current.heard(rev);
    else if (!versionId && shown !== null && rev > shown) load.current();
  }, [rev, shown, versionId]);

  return {
    problem,
    retry: useCallback(() => load.current(), []),
    /** Call after every change. */
    changed: useCallback(() => saver.current?.changed(), []),
    /** Saves now what is waiting. */
    flush: useCallback(async () => saver.current?.flush(), []),
    conflict,
    endConflict: useCallback(() => setConflict(null), []),
  };
}
