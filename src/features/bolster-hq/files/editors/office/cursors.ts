import { sayWhereIAm } from "../../screen/presence";
import { useOpenFile } from "../../screen/useOpenFile";
import type { FileVisitor } from "../../types";
import type { OfficeFrame } from "./conversation";

/* Where everyone is in the file. That goes the way of all presence in HQ and not into
   the list of changes: only the newest place counts, and nobody needs it tomorrow. */

/** Other kinds of editors say it in their own way. */
const MARK = "office:";
const LONGEST = 8_000;

/** What another person's tab said about where they are, or null. */
export const placeOf = ({ state }: FileVisitor) =>
  state?.startsWith(MARK) ? state.slice(MARK.length) : null;

/** A very large selection is not worth sending. The last place stays. */
export const sayPlace = (at: string) => {
  if (at.length < LONGEST) sayWhereIAm(MARK + at);
};

/** Tells the frame where the others are, now and whenever they move. */
export function followOthers(fileId: string, frame: OfficeFrame) {
  const known = new Map<string, string | null>();
  const look = () => {
    const { fileId: open, visitors } = useOpenFile.getState();
    if (open !== fileId) return;
    for (const visitor of visitors) {
      const at = placeOf(visitor);
      if (known.get(visitor.clientId) === at) continue;
      known.set(visitor.clientId, at);
      frame.tell("cursor", { clientId: visitor.clientId, at });
    }
  };
  look();
  return useOpenFile.subscribe(look);
}
