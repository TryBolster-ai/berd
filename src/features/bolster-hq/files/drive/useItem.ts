import type { CSSProperties } from "react";
import { canDo, type HqFile, titleOf } from "../types";
import { useFiles } from "../useFiles";
import { useClipboard } from "./clipboard";
import { isOver, useDrag } from "./drag";
import { sizeOf } from "./fileFacts";
import type { Moment } from "./sorting";
import { parentsOf } from "./tree";
import { useDrive } from "./useDrive";

/** What a line of the list and a tile of the grid have in common. */
export interface ItemProps {
  file: HqFile;
  size: string;
  selected: boolean;
  look: CSSProperties;
  moment: Moment;
  /** Only in search results. */
  words?: string[];
  snippet?: string;
  path: string;
  attributes: Record<string, string | number | boolean | undefined>;
}

export const itemId = (fileId: string) => `drive-${fileId}`;

/** How one file stands now: selected, under the keyboard, cut, or about to receive
    what is dragged over it. */
export function useItem(
  file: HqFile,
  index: number,
  { moment, words, snippet }: Pick<ItemProps, "moment" | "words" | "snippet">,
): ItemProps {
  // Only the words it shows, and not all files: those are new after each change of any
  // file, and every line was drawn again for it.
  const size = useFiles((s) => sizeOf(s.files, file));
  const path = useFiles((s) =>
    words
      ? parentsOf(s.files, file)
          .map((p) => titleOf(p))
          .join(" › ")
      : "",
  );
  const selected = useDrive((s) => s.selection.ids.has(file.id));
  const active = useDrive(
    (s) => s.selection.active === file.id && s.selection.ids.size !== 1,
  );
  const cut = useClipboard((s) => s.cut && s.ids.includes(file.id));
  const over = useDrag((s) => isOver(s.over, file.id));
  const dragged = useDrag((s) => s.files.some((f) => f.id === file.id));
  const takesFiles =
    file.kind === "folder" && canDo(file, "editor") && !file.trashed;
  return {
    file,
    size,
    selected,
    moment,
    words,
    snippet,
    path,
    look: {
      ...(selected || over ? { background: "var(--b-selected-bg)" } : {}),
      ...(over
        ? { boxShadow: "inset 0 0 0 2px var(--b-focus)" }
        : active
          ? { boxShadow: "inset 0 0 0 1px var(--b-focus)" }
          : {}),
      ...(cut || dragged ? { opacity: 0.45 } : {}),
    },
    attributes: {
      id: itemId(file.id),
      "data-file-id": file.id,
      "aria-selected": selected,
      "aria-rowindex": index + 1,
      ...(takesFiles ? { "data-drop-into": file.id } : {}),
    },
  };
}
