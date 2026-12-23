import { IndexeddbPersistence } from "y-indexeddb";
import type * as Y from "yjs";
import { useBolsterHqStore } from "../../../../store/useBolsterHqStore";

export interface LocalCopy {
  /** Marks what was read from it, which HQ may have already. */
  origin: unknown;
  hasContent: boolean;
  close: () => void;
  /** Removes it from this device. */
  forget: () => void;
}

/**
 * The page as it was last on this device, with everything not sent yet. Each person
 * has their own, because two people can use the same computer.
 *
 * Null when the browser keeps nothing, as some do in a private window. Then what is
 * typed is only kept once HQ has it.
 */
export async function openLocalCopy(
  fileId: string,
  doc: Y.Doc,
): Promise<LocalCopy | null> {
  if (typeof indexedDB === "undefined") return null;
  const person = useBolsterHqStore.getState().currentUserId;
  try {
    const store = new IndexeddbPersistence(`hq-page:${person}:${fileId}`, doc);
    // Some browsers never answer when they have no space or no permission.
    const opened = await Promise.race([
      store.whenSynced.then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), 1_500)),
    ]);
    if (!opened) {
      void store.destroy().catch(() => {});
      return null;
    }
    return {
      origin: store,
      hasContent: doc.getXmlFragment("default").length > 0,
      close: () => void store.destroy().catch(() => {}),
      forget: () => void store.clearData().catch(() => {}),
    };
  } catch {
    return null;
  }
}
