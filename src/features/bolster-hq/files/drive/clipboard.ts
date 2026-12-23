import { create } from "zustand";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";
import { copyFiles, type Destination } from "./actions";
import { moveFiles } from "./moves";

/** Files that were cut or copied in HQ, until they are pasted somewhere. */
export const useClipboard = create<{ ids: string[]; cut: boolean }>(() => ({
  ids: [],
  cut: false,
}));

export const clipboard = {
  put: (files: HqFile[], cut: boolean) =>
    useClipboard.setState({ ids: files.map((f) => f.id), cut }),
  clear: () => useClipboard.setState({ ids: [], cut: false }),
  async paste(to: Destination) {
    const { ids, cut } = useClipboard.getState();
    const { files } = useFiles.getState();
    const chosen = ids.flatMap((id) => files[id] ?? []);
    if (chosen.length === 0) return;
    if (!cut) {
      await copyFiles(chosen, to);
      return;
    }
    // Cut files can be pasted once, as on a computer.
    clipboard.clear();
    await moveFiles(chosen, to.parentId);
  },
};
