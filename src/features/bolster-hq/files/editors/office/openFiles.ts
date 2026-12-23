import { useOpenFile } from "../../screen/useOpenFile";
import type { FileVersion, HqFile } from "../../types";
import { createSession, type OfficeSession } from "./session";

/* Which office files are open in this tab, also those that nobody sees any more.

   Somebody who goes elsewhere in HQ leaves at once. The file stays a moment longer,
   hidden, until the last words have arrived and the file is written. Somebody who comes
   back in that time finds it as it was. While they look at an earlier version, the file
   itself waits behind it. */

interface Entry {
  key: string;
  fileId: string;
  session: OfficeSession;
  isShown: boolean;
  /** Stops waiting for the moment to close it. */
  stay: () => void;
}
const open = new Map<string, Entry>();

/** React shows and hides a screen twice when it looks for mistakes, and a person can
    come right back. */
const MOMENT_MS = 100;

export interface OfficeFile {
  file: HqFile;
  version: FileVersion | null;
  readOnly: boolean;
}

/** Whoever may edit now and could not before needs another kind of editor. */
const keyOf = ({ file, version, readOnly }: OfficeFile) =>
  `${file.id}:${version?.id ?? readOnly}`;

const isOnScreen = (fileId: string) => useOpenFile.getState().fileId === fileId;

/** Puts a file on the screen, in this place. Call `hide` when it goes away. */
export function showFile(what: OfficeFile, place: HTMLElement) {
  const key = keyOf(what);
  const entry = open.get(key) ?? {
    key,
    fileId: what.file.id,
    session: createSession(what),
    isShown: true,
    stay: () => {},
  };
  open.set(key, entry);
  entry.stay();
  entry.isShown = true;
  const { session } = entry;
  session.stage.follow(place);
  session.showSaving();
  return {
    session,
    hide() {
      entry.isShown = false;
      session.stage.hide();
      closeSoon(entry);
    },
  };
}

function closeSoon(entry: Entry) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(timer);
    // An earlier version is not worth keeping.
    if (entry.session.isLive && isOnScreen(entry.fileId)) return;
    timer = setTimeout(() => {
      entry.stay();
      void close(entry);
    }, MOMENT_MS);
  };
  const stopLooking = useOpenFile.subscribe((s, was) => {
    if (s.fileId !== was.fileId) look();
  });
  entry.stay = () => {
    clearTimeout(timer);
    stopLooking();
  };
  look();
}

async function close(entry: Entry) {
  const { key, session, fileId } = entry;
  await session.finish();
  // They came back meanwhile.
  if (entry.isShown || open.get(key) !== entry) return;
  open.delete(key);
  session.end();
  // The screen said already that this tab has left, but writing the file brought it
  // back into the list.
  if (session.isLive && !isOnScreen(fileId))
    await session.leaveList().catch(() => {});
}
