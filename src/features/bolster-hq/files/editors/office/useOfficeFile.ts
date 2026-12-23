import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { followSpots } from "../../links";
import { type EditorHandle, openFileActions } from "../../screen/useOpenFile";
import type { EditorProps } from "../registry";
import { placeOf } from "./cursors";
import { showFile } from "./openFiles";
import type { OfficeSession } from "./session";

/** Opens the file in `place`. Null until the place is on the page. */
export function useOfficeFile(
  { file, version, readOnly }: EditorProps,
  place: RefObject<HTMLElement | null>,
) {
  const [session, setSession] = useState<OfficeSession | null>(null);
  const versionId = version?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new name or a new save of the same file is not another file
  useLayoutEffect(() => {
    if (!place.current) return;
    const shown = showFile({ file, version, readOnly }, place.current);
    setSession(shown.session);
    return shown.hide;
  }, [file.id, versionId, readOnly, place]);
  return session;
}

/** What the panels beside the file can ask of it. */
export function useOfficeHandle(
  session: OfficeSession,
  fileId: string,
  isOpen: boolean,
) {
  useEffect(() => {
    if (!isOpen) return;
    const handle: EditorHandle = {
      selection: session.selection,
      read: session.read,
      goTo: session.goTo,
      follow(visitor) {
        const at = placeOf(visitor);
        if (at) session.goTo({ person: visitor.clientId });
      },
    };
    if (session.isLive) handle.flush = session.flush;
    if (session.isLive && !session.readOnly) handle.apply = session.apply;
    const stops = [
      openFileActions.register(handle),
      followSpots(fileId, session.goToSpot),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [session, fileId, isOpen]);
}
