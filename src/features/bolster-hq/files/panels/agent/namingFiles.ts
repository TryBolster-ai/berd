import { useMemo } from "react";
import { isListed } from "../../drive/tree";
import { type HqFile, titleOf } from "../../types";
import { useFiles } from "../../useFiles";

export interface Naming {
  /** Where the @ is. */
  from: number;
  query: string;
}

/* An @ inside a word is an email address. Names of files have spaces in them. */
const NAMING = /(?:^|[\s(])@([^@\n]{0,60})$/;
const MOST = 8;

/** The name of a file someone is typing after an @, up to where they are. */
export function namingAt(text: string, caret: number): Naming | null {
  const found = NAMING.exec(text.slice(0, caret));
  return found && { query: found[1], from: caret - found[1].length - 1 };
}

/** Every word they typed begins a word in the name. What they opened last is first.
    @param files those in their lists */
export function filesNamed(
  files: HqFile[],
  query: string,
  without: string[],
): HqFile[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return files
    .filter((f) => {
      if (f.kind === "folder") return false;
      if (without.includes(f.id)) return false;
      const name = ` ${titleOf(f).toLowerCase()}`;
      return words.every((w) => name.includes(` ${w}`));
    })
    .sort((a, b) => (b.openedAt ?? "").localeCompare(a.openedAt ?? ""))
    .slice(0, MOST);
}

export function useFilesNamed(naming: Naming | null, without: string[]) {
  const files = useFiles((s) => s.files);
  const query = naming?.query;
  const left = without.join(" ");
  return useMemo(
    () =>
      query === undefined
        ? []
        : filesNamed(
            Object.values(files).filter((f) => isListed(files, f)),
            query,
            left.split(" "),
          ),
    [files, query, left],
  );
}
