import { useEffect, useState } from "react";
import type { HqFile } from "../types";
import { canLoad, nameOf } from "./load";
import { peekPreview, takePreview } from "./taken";
import type { Preview } from "./types";

/**
 * What a file looks like, small. Null when it has only its icon, and undefined for the
 * moment until that is known.
 *
 * Only for what is on the screen: each one is asked for.
 */
export function usePreview(
  file: HqFile | null | undefined,
): Preview | null | undefined {
  const [last, setLast] = useState<{ id: string; is: Preview | null }>();
  const has = file && canLoad(file) ? file : null;
  const name = has && nameOf(has);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the name says when it differs
  useEffect(() => {
    const taken = has && takePreview(has);
    if (!taken) return;
    let isWanted = true;
    void taken.ready.then((is) => isWanted && setLast({ id: has.id, is }));
    return () => {
      isWanted = false;
      taken.leave();
    };
  }, [name]);
  if (!has) return null;
  const now = peekPreview(has);
  if (now !== undefined) return now;
  // The last one stays until the new one is here, so that a page does not blink with
  // every word that someone writes in it.
  return last?.id === has.id ? last.is : undefined;
}
