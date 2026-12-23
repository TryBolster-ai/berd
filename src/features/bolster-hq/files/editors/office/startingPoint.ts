import { fileApi } from "../../api";
import type { HqFile } from "../../types";
import type { Opening } from "./conversation";
import type { LiveList } from "./list";

const WAIT_MS = 5_000;

/**
 * What this tab opens the file from.
 *
 * All who edit together have to start from the very same bytes. The first one makes them
 * from the file, and the others wait for that.
 *
 * Somebody who may only look while nobody edits sees the file by itself. Once the first
 * one comes to edit it, there is a list to follow, and `onFollow` is called.
 *
 * @param isMade tells when somebody has made them. Give it a function each time.
 */
export async function startingPoint(
  file: HqFile,
  list: LiveList,
  isMade: (tell: () => void) => void,
  onFollow: () => void,
): Promise<Pick<Opening, "live" | "canEdit" | "base" | "bytes">> {
  for (;;) {
    const made = new Promise<void>(isMade);
    const { base, canEdit } = await list.open();
    if (base === "ready")
      return { live: true, canEdit, base: await list.base() };
    if (base !== "wait") {
      const isMaker = base === "make";
      if (!isMaker) isMade(onFollow);
      const blob = await fileApi.bytes(file.id);
      return {
        live: isMaker,
        canEdit: isMaker && canEdit,
        bytes: await blob.arrayBuffer(),
      };
    }
    // Whoever makes it may have closed their computer, so this asks again.
    await Promise.race([
      made,
      new Promise((resolve) => setTimeout(resolve, WAIT_MS)),
    ]);
  }
}
