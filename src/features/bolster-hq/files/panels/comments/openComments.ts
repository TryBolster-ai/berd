import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import { openFileActions, useOpenFile } from "../../screen/useOpenFile";
import { placeIn } from "./threads";

/* An office file can take this long to open. */
const PATIENCE_MS = 20_000;

type OpenFile = ReturnType<typeof useOpenFile.getState>;

/** Calls `then` once this file is on screen and `ready`, unless they went to another
    one in the meantime. */
function whenOpen(
  fileId: string,
  ready: (s: OpenFile) => boolean,
  then: () => void,
) {
  const left = () => {
    const { view, activeFileId } = useBolsterHqStore.getState();
    return view !== "file" || activeFileId !== fileId;
  };
  const check = (s: OpenFile) => {
    const here = s.fileId === fileId && ready(s);
    if (!left() && !here) return;
    stop();
    // Not right now: a file that opens clears what the last one had open, and may
    // still be doing that.
    if (here) setTimeout(() => !left() && then());
  };
  const unsubscribe = useOpenFile.subscribe(check);
  const timer = setTimeout(() => stop(), PATIENCE_MS);
  const stop = () => {
    unsubscribe();
    clearTimeout(timer);
  };
  check(useOpenFile.getState());
}

async function showPlace(fileId: string, threadId: string) {
  const all = await fileApi.comments(fileId).catch(() => []);
  const anchor = all.find((c) => c.id === threadId)?.anchor;
  const { fileId: now, editor } = useOpenFile.getState();
  // They may have gone on to another file while the comments were on their way.
  if (anchor && now === fileId) editor.goTo?.(placeIn(anchor));
}

/** Opens a file with its comments. With a thread, that one is lit up in the panel,
    and in the file the text it is about. */
export function openComments(fileId: string, threadId?: string) {
  useBolsterHqStore.getState().openFile(fileId);
  whenOpen(
    fileId,
    () => true,
    () => {
      openFileActions.setPanel("comments");
      if (!threadId) return;
      openFileActions.showThread(threadId);
      whenOpen(
        fileId,
        (s) => Boolean(s.editor.goTo),
        () => void showPlace(fileId, threadId),
      );
    },
  );
}
