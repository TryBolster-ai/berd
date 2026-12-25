import { hasFileServer } from "../files/api";
import { useFiles } from "../files/useFiles";
import type { SidebarItem } from "../types";
import { stuffTree } from "./tree";
import { useStuff } from "./useStuff";
import { useThings } from "./useThings";

/**
 * Everything in "Stuff" as one tree.
 *
 * @param items the company's sidebar, without what stays above Stuff
 * @returns `settled` is false until the places and the files are known, or could not be
 *   loaded. Before that everything would be loose for a moment, and then jump to its
 *   folder
 */
export function useStuffTree(items: SidebarItem[]) {
  const things = useThings(items);
  const { places, settled } = useStuff();
  const files = useFiles((s) => s.files);
  const hasFiles = useFiles((s) => s.loaded || s.problem !== null);
  return {
    tree: stuffTree(
      things,
      places,
      files,
      !items.some((i) => i.id === "files" && i.hidden),
    ),
    settled: settled && (hasFiles || !hasFileServer()),
  };
}
