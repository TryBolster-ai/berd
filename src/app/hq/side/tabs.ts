import type { Page } from "../browser/page";

/** Always there, and without an ✕. */
export const FIXED = ["preview", "design", "changes", "terminal"] as const;

/** What the panel can have in front: one of those, a page by its id or a file by its path. */
export type TabKey =
  | (typeof FIXED)[number]
  | `page:${string}`
  | `file:${string}`;

export const pageTab = (pageId: string): TabKey => `page:${pageId}`;
export const fileTab = (path: string): TabKey => `file:${path}`;

/** What a tab shows that somebody opened. null for the three that are always there. */
export function openedIn(
  tab: TabKey,
): { page: string } | { file: string } | null {
  if (tab.startsWith("page:")) return { page: tab.slice("page:".length) };
  if (tab.startsWith("file:")) return { file: tab.slice("file:".length) };
  return null;
}

/* Preview and a file that is shown as a page keep a page of the browser for themselves, known
   by its id. All other pages have a tab each. */

export const previewPage = (changeId: string) => `preview:${changeId}`;

/** With the change in it: two changes can show the same file outside of their folders. */
export const filePage = (changeId: string, path: string) =>
  `file:${changeId}:${path}`;

/** The tab that a page of the browser is shown in. */
export function tabOf({ id, changeId }: Pick<Page, "id" | "changeId">): TabKey {
  if (id === previewPage(changeId)) return "preview";
  const ofFiles = filePage(changeId, "");
  return id.startsWith(ofFiles)
    ? fileTab(id.slice(ofFiles.length))
    : pageTab(id);
}
