import { create } from "zustand";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";

/* Which folders and pages are open in the sidebar. Each person's own, and
   remembered on this device. */

const NONE: ReadonlySet<string> = new Set();
const keyFor = (personId: string) => `bolster-hq:files-open:${personId}`;

function read(personId: string): ReadonlySet<string> {
  try {
    const ids = JSON.parse(localStorage.getItem(keyFor(personId)) ?? "[]");
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return NONE;
  }
}

const useStore = create<Record<string, ReadonlySet<string>>>(() => ({}));

const openNow = (personId: string) => {
  const had = useStore.getState()[personId];
  if (had) return had;
  const ids = read(personId);
  useStore.setState({ [personId]: ids });
  return ids;
};

export function useOpenFolders(): ReadonlySet<string> {
  const me = useBolsterHqStore((s) => s.currentUserId);
  const ids = useStore((s) => s[me]);
  return ids ?? openNow(me);
}

export function setFoldersOpen(folderIds: string[], open: boolean) {
  const me = useBolsterHqStore.getState().currentUserId;
  const before = openNow(me);
  if (folderIds.every((id) => before.has(id) === open)) return;
  const next = new Set(before);
  for (const id of folderIds)
    if (open) next.add(id);
    else next.delete(id);
  useStore.setState({ [me]: next });
  try {
    localStorage.setItem(keyFor(me), JSON.stringify([...next]));
  } catch {
    // Storage can be blocked. They stay open until HQ closes.
  }
}
