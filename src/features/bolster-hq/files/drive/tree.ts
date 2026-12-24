import { isTemplate } from "../templates/marker";
import type { HqFile } from "../types";

export type Files = Record<string, HqFile>;

const order = new Intl.Collator(undefined, { numeric: true });
export const byName = (a: HqFile, b: HqFile) => order.compare(a.title, b.title);
/** The order people gave files in the sidebar. The same for everyone. */
const byPlace = (a: HqFile, b: HqFile) =>
  a.position - b.position || byName(a, b);

interface Tree {
  /** Everything in each file, whether it is listed or not. */
  inside: Map<string, HqFile[]>;
  /** What belongs in this person's own lists, by the file it shows under. */
  listed: Map<string | null, HqFile[]>;
}

const trees = new WeakMap<Files, Tree>();

/** Worked out once for each change of the files, because the sidebar and the list
    beside it both need it. */
function treeOf(files: Files): Tree {
  const had = trees.get(files);
  if (had) return had;
  const tree: Tree = { inside: new Map(), listed: new Map() };
  const put = <K>(map: Map<K, HqFile[]>, key: K, file: HqFile) => {
    const list = map.get(key);
    if (list) list.push(file);
    else map.set(key, [file]);
  };
  for (const file of Object.values(files)) {
    if (file.parentId) put(tree.inside, file.parentId, file);
    if (!isListed(files, file)) continue;
    put(tree.listed, shownIn(files, file.id), file);
  }
  for (const list of [...tree.inside.values(), ...tree.listed.values()])
    list.sort(byPlace);
  trees.set(files, tree);
  return tree;
}

/** The outermost of the file itself and what it is in that is like this. */
function outermostOf(
  files: Files,
  file: HqFile,
  isLikeThis: (file: HqFile) => boolean,
): HqFile | null {
  const seen = new Set<HqFile>();
  let found: HqFile | null = null;
  for (
    let at: HqFile | undefined = file;
    at && !seen.has(at);
    at = files[at.parentId ?? ""]
  ) {
    if (isLikeThis(at)) found = at;
    seen.add(at);
  }
  return found;
}

/** In the trash itself, or in something that is. The server says so too, but only
    a moment after a folder with much in it was put there. */
export const inTrash = (files: Files, file: HqFile) =>
  outermostOf(files, file, (f) => f.trashed) !== null;

/** The template that a file is, or is a part of. */
export const templateOf = (files: Files, file: HqFile) =>
  outermostOf(files, file, isTemplate);

/** Neither in the trash, nor something they only see because they are an admin. */
const isTheirs = (files: Files, file: HqFile) =>
  !file.onlyAsAdmin && !inTrash(files, file);

/**
 * Whether it belongs in someone's own lists, in what they search and in what they
 * choose from. Not what is in the trash, what they can only see because they are an
 * admin, or a template: those have a place of their own, see templates/, and would pass
 * for the real thing.
 *
 * @param from the file someone is working in. When that is in a template, what else is
 *   in the same one counts too, because each copy of it gets its own
 */
export function isListed(files: Files, file: HqFile, from?: string) {
  if (!isTheirs(files, file)) return false;
  const template = templateOf(files, file);
  if (!template) return true;
  const here = files[from ?? ""];
  return Boolean(here) && templateOf(files, here) === template;
}

/** The file it shows in. One in a folder that this person does not see themselves
    shows at the top. */
export function shownIn(files: Files, id: string): string | null {
  const parent = files[files[id]?.parentId ?? ""];
  return parent && isTheirs(files, parent) ? parent.id : null;
}

/** What shows in a file, or at the top. */
export const listedIn = (files: Files, id: string | null) =>
  treeOf(files).listed.get(id) ?? [];

/** Everything in a folder that an admin or someone looking in the trash opened. */
export const allIn = (files: Files, id: string) =>
  treeOf(files).inside.get(id) ?? [];

/** The files it is in, from the top down. */
export function parentsOf(files: Files, file: HqFile): HqFile[] {
  const parents: HqFile[] = [];
  for (
    let up = files[file.parentId ?? ""];
    up && !parents.includes(up);
    up = files[up.parentId ?? ""]
  )
    parents.unshift(up);
  return parents;
}

/** Itself counts, because neither can go inside the other. */
export const isWithin = (files: Files, file: HqFile, folderId: string | null) =>
  file.id === folderId || parentsOf(files, file).some((p) => p.id === folderId);

/** One of several, without those that come along with a folder that is also there. */
export const topOnly = (files: Files, chosen: HqFile[]) => {
  const ids = new Set(chosen.map((f) => f.id));
  return chosen.filter((f) => !parentsOf(files, f).some((p) => ids.has(p.id)));
};

export interface TreeRow {
  file: HqFile;
  depth: number;
  /** Null when there is nothing to open. */
  open: boolean | null;
}

const IN_SIDEBAR = new Set<HqFile["kind"]>([
  "folder",
  "page",
  "database",
  "document",
  "sheet",
  "slides",
]);

/** Folders and what people write in HQ. Documents, spreadsheets and slides used to be
    left out, and somebody who had just made one from the sidebar looked for it there in
    vain. PDFs, pictures and other uploads are only in the Drive: there can be thousands
    of them, and they would bury the rest. */
export const inSidebar = (file: HqFile) => IN_SIDEBAR.has(file.kind);

/** The lines of the sidebar's tree: everything whose parents are all open. */
export function treeRows(files: Files, open: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const add = (id: string | null, depth: number) => {
    for (const file of listedIn(files, id)) {
      if (!inSidebar(file)) continue;
      const holds = listedIn(files, file.id).some(inSidebar);
      rows.push({ file, depth, open: holds ? open.has(file.id) : null });
      if (holds && open.has(file.id)) add(file.id, depth + 1);
    }
  };
  add(null, 0);
  return rows;
}
