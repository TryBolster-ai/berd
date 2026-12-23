import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { followSpots } from "../../links";
import { type EditorHandle, openFileActions } from "../../screen/useOpenFile";
import type { HqFile } from "../../types";
import type { EditorProps } from "../registry";
import { placeOf } from "./cursors";
import { listenForKeys } from "./keys";
import { flushFile, showFile } from "./openFiles";
import { isOldFormat, type OfficeSession } from "./session";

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
  file: HqFile,
  isOpen: boolean,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new name is not another file
  useEffect(() => {
    if (!isOpen) return;
    const handle: EditorHandle = {
      selection: session.selection,
      read: session.read,
      goTo: (place) => void session.goTo(place),
      focus: session.focus,
      comment: session.comment,
      pdf: session.pdf,
      follow(visitor) {
        const at = placeOf(visitor);
        if (at) void session.goTo({ person: visitor.clientId });
      },
    };
    const { present } = session;
    if (present) handle.present = () => void present();
    if (!isOldFormat(file)) handle.flush = () => flushFile(file.id);
    const { isLocked } = session.view.getState();
    if (session.isLive && !session.readOnly && !isLocked)
      handle.apply = session.apply;
    const stops = [
      listenForKeys(file, session),
      openFileActions.register(handle),
      followSpots(file.id, session.goToSpot),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [session, file.id, isOpen]);
}
