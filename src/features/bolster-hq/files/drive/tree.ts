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

/** In the trash itself, or in something that is. The server says so too, but only
    a moment after a folder with much in it was put there. */
export function inTrash(files: Files, file: HqFile): boolean {
  const seen = new Set<HqFile>();
  for (
    let at: HqFile | undefined = file;
    at && !seen.has(at);
    at = files[at.parentId ?? ""]
  ) {
    if (at.trashed) return true;
    seen.add(at);
  }
  return false;
}

/** Whether it belongs in someone's own lists: not what is in the trash, and not
    what they can only see because they are an admin. */
export const isListed = (files: Files, file: HqFile) =>
  !file.onlyAsAdmin && !inTrash(files, file);

/** The file it shows in. One in a folder that this person does not see themselves
    shows at the top. */
export function shownIn(files: Files, id: string): string | null {
  const parent = files[files[id]?.parentId ?? ""];
  return parent && isListed(files, parent) ? parent.id : null;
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

/** Folders and pages, which are what the sidebar has. Other files would bury them. */
export const inSidebar = (file: HqFile) =>
  file.kind === "folder" || file.kind === "page" || file.kind === "database";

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
