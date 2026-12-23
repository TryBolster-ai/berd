import {
  hasWords,
  isEmptySearch,
  nameScore,
  readSearch,
  searchName,
} from "@hq-shared/search/query.mjs";
import { isListed } from "@/features/bolster-hq/files/drive/tree";
import { fileLink } from "@/features/bolster-hq/files/links";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { fileOf, useFiles } from "@/features/bolster-hq/files/useFiles";
import {
  isTauriRuntime,
  openExternalUrl,
} from "@/features/bolster-hq/platform/bridge";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";

/** Files with these words in their name, the best first. Without words, the ones
    this person opened last.
    @param from the page they are for, see `isListed` */
export function findFiles(
  words: string,
  {
    most = 8,
    kinds,
    from,
  }: { most?: number; kinds?: HqFile["kind"][]; from?: string } = {},
): HqFile[] {
  const search = readSearch(words);
  const all = useFiles.getState().files;
  const files = Object.values(all).filter(
    (f) => isListed(all, f, from) && (!kinds || kinds.includes(f.kind)),
  );
  const latest = (f: HqFile) => f.openedAt ?? f.updatedAt;
  if (isEmptySearch(search))
    return files
      .sort((a, b) => latest(b).localeCompare(latest(a)))
      .slice(0, most);
  const score = new Map<HqFile, number>();
  for (const f of files) {
    const name = searchName(f);
    if (hasWords(search, name)) score.set(f, nameScore(search, name));
  }
  return [...score.keys()]
    .sort(
      (a, b) =>
        (score.get(b) ?? 0) - (score.get(a) ?? 0) ||
        latest(b).localeCompare(latest(a)),
    )
    .slice(0, most);
}

/**
 * Calls back now, and again when something about the file is different: a new name,
 * the trash, or that they may not see it any more.
 *
 * @param draw the second value is false while the files are still on their way, when
 *   nobody can say yet that one is missing
 */
export function watchFile(
  id: string,
  draw: (file: HqFile | undefined, known: boolean) => void,
): () => void {
  let last: string | null = null;
  const look = () => {
    const [file, loaded] = fileNow(id);
    const now = `${loaded}:${file && [file.title, file.icon, file.trashed, file.rev, file.preview, file.kind].join("\n")}`;
    if (now === last) return;
    last = now;
    draw(file, loaded);
  };
  look();
  return useFiles.subscribe(look);
}

/** The file, and whether it is known by now that it is missing when it is. */
export const fileNow = (id: string): [HqFile | undefined, boolean] => [
  fileOf(id),
  useFiles.getState().loaded,
];

/** What stands in place of the name of a file someone may not open. It may be gone or
    not theirs to see, and which of the two is not said. */
export const NO_ACCESS = "No access";

/** Where a page is, such as "Marketing / Plans", to tell two of one name apart. */
export function whereIs(file: HqFile): string {
  const { files } = useFiles.getState();
  const path: string[] = [];
  const seen = new Set([file.id]);
  for (
    let up = files[file.parentId ?? ""];
    up && !seen.has(up.id);
    up = files[up.parentId ?? ""]
  ) {
    seen.add(up.id);
    path.unshift(up.title || "Untitled");
  }
  return path.join(" / ");
}

/** Held while clicking, as anywhere in a browser, it opens a tab. The desktop app has no
    tabs, so there a click with it is like any other. */
export const isForNewTab = (click?: MouseEvent) =>
  Boolean(click && (click.metaKey || click.ctrlKey)) && !isTauriRuntime();

/** @param click how they asked for it, which decides where it opens */
export function openHqFile(id: string, click?: MouseEvent, spot?: string) {
  if (isForNewTab(click)) void openExternalUrl(fileLink(id, spot));
  else useBolsterHqStore.getState().openFile(id);
}
