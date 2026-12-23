import { useMemo } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { type HqFile, titleOf } from "../types";
import { useFiles } from "../useFiles";
import { filesAt } from "./places";
import { parentsOf } from "./tree";
import { useSearch } from "./useSearch";

const MOST_RECENT = 5;
const MOST_FOUND = 8;
const NOBODY: ReadonlySet<string> = new Set();

export interface PaletteFile {
  file: HqFile;
  /** The words that were found in it, or where it is. */
  about: string;
}

/** Files for the ⌘K palette: the last ones opened, or what fits the words, by name
    and by content. The same search as in the Drive, operators included. */
export function usePaletteFiles(query: string): PaletteFile[] {
  const files = useFiles((s) => s.files);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const results = useSearch(query);
  return useMemo(() => {
    const list = results
      ? results.files.slice(0, MOST_FOUND)
      : query.trim()
        ? []
        : filesAt("recent", files, { me, shared: NOBODY }).slice(
            0,
            MOST_RECENT,
          );
    return list.map((file) => ({
      file,
      about:
        results?.snippets.get(file.id) ||
        ["Files", ...parentsOf(files, file).map(titleOf)].join(" › "),
    }));
  }, [files, me, query, results]);
}
