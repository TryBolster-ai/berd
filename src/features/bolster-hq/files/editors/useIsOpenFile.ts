import { useState } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";

/**
 * Whether this editor is the file they have open, and not a look at one from the list
 * of files or inside a page. Only the open file has comments, others in it and a place
 * in links. A look would otherwise speak for the page around it.
 *
 * It stays what it was when the editor started, also while another file opens.
 */
export function useIsOpenFile(id: string) {
  const [isOpen] = useState(() => {
    const { view, activeFileId } = useBolsterHqStore.getState();
    return view === "file" && activeFileId === id;
  });
  return isOpen;
}
