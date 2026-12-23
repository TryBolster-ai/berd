import {
  getAuthorizedBrainRepoIds,
  useBolsterHqStore,
} from "../store/useBolsterHqStore";
import type { BrainDoc } from "../types";
import { newPagePath } from "./fileTree";

/**
 * Saves a page of the company's files, a new one when `doc` is missing, and
 * returns its path. Null when it has no title or there is no brain to put it in.
 */
export function savePage(
  doc: BrainDoc | undefined,
  title: string,
  text: string,
): string | null {
  const s = useBolsterHqStore.getState();
  // New pages go to the shared brain. Private brains hold restricted
  // material, so nothing lands there without being filed there on purpose.
  const readable = getAuthorizedBrainRepoIds(s);
  const repoId =
    doc?.repoId ??
    s.connectedRepos.find((r) => !r.private && readable.includes(r.id))?.id;
  if (!title.trim() || !repoId) return null;
  const path = doc?.path ?? newPagePath(title, Object.keys(s.brainDocs));
  void s.rememberToBrain({
    repoId,
    path,
    title: title.trim(),
    folder: doc?.folder ?? "Pages",
    summary: text.trim(),
  });
  return path;
}
