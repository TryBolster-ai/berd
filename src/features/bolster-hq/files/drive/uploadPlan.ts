import { canDo, type HqFile } from "../types";
import type { Brought } from "./dropped";
import { freeName, joinName, splitName } from "./names";
import { type Files, listedIn } from "./tree";

/** What to do with a file that has the name of one that is already there. */
export type OnSame = "version" | "both" | "skip";

export interface PlannedUpload {
  file: File;
  path: string[];
  /** What it will be called, when that is not its own name. */
  name: string;
  /** Saved over this file, whose history keeps what was there. */
  over: HqFile | null;
}

export interface UploadPlan {
  uploads: PlannedUpload[];
  /** Folders with nothing in them. */
  emptyFolders: string[][];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A folder with that name that is already there. What is brought goes into it, as
    when copying folders on a computer. */
export const folderCalled = (
  files: Files,
  parentId: string | null,
  name: string,
) =>
  listedIn(files, parentId).find(
    (f) => f.kind === "folder" && same(f.title, name) && canDo(f, "editor"),
  );

/** Markdown becomes a page, so its extension goes. */
const savedName = (name: string) => {
  const { title, ext } = splitName(name);
  return ext === "md" || ext === "markdown" ? title : joinName({ title, ext });
};

/** Capitals do not make another folder, as on Windows and macOS. */
const keyOf = (path: string[]) => path.join("/").toLowerCase();

type Names = ReadonlyMap<string, HqFile>;

/** Gives what is in the folder at a path, by name. Empty when it is not there yet.
    Each folder is looked through once, however many files go into it. */
function namesIn(files: Files, parentId: string | null) {
  const known = new Map<string, Names>();
  const look = (path: string[]): Names => {
    let at: string | null = parentId;
    for (const name of path) {
      const folder = folderCalled(files, at, name);
      if (!folder) return new Map();
      at = folder.id;
    }
    return new Map(
      listedIn(files, at)
        .filter((f) => f.kind !== "folder")
        .map((f) => [joinName(f).toLowerCase(), f]),
    );
  };
  return (path: string[]): Names => {
    const names = known.get(keyOf(path)) ?? look(path);
    known.set(keyOf(path), names);
    return names;
  };
}

/** Which of these are already there, to ask once what to do with all of them. */
export const alreadyThere = (
  brought: Brought[],
  files: Files,
  parentId: string | null,
): HqFile[] => {
  const namesAt = namesIn(files, parentId);
  return brought.flatMap(({ path, file }) => {
    const found = file && namesAt(path).get(savedName(file.name).toLowerCase());
    return found ? [found] : [];
  });
};

/**
 * Decides for each file where it goes and under which name.
 *
 * A page never gets a new version this way, because people may be typing in it. The
 * Markdown file becomes another page beside it. Nor does a file they may not change.
 */
export function planUploads(
  brought: Brought[],
  files: Files,
  parentId: string | null,
  onSame: OnSame,
): UploadPlan {
  const plan: UploadPlan = { uploads: [], emptyFolders: [] };
  const namesAt = namesIn(files, parentId);
  // Names in use for each folder, the ones added here included.
  const taken = new Map<string, Set<string>>();
  for (const { path, file } of brought) {
    if (!file) {
      plan.emptyFolders.push(path);
      continue;
    }
    const there = namesAt(path);
    const names = taken.get(keyOf(path)) ?? new Set(there.keys());
    taken.set(keyOf(path), names);
    const found = there.get(savedName(file.name).toLowerCase());
    if (found && onSame === "skip") continue;
    if (
      found &&
      onSame === "version" &&
      found.kind !== "page" &&
      canDo(found, "editor")
    ) {
      plan.uploads.push({ file, path, name: file.name, over: found });
      continue;
    }
    const saved = freeName(savedName(file.name), names);
    names.add(saved.toLowerCase());
    const isPage = savedName(file.name) !== joinName(splitName(file.name));
    plan.uploads.push({
      file,
      path,
      name: isPage ? `${saved}.md` : saved,
      over: null,
    });
  }
  return plan;
}
