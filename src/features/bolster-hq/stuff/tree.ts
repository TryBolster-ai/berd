import { type Files, isListed, listedIn, shownIn } from "../files/drive/tree";
import { type HqFile, titleOf } from "../files/types";
import { placesAt } from "../lib/sidebarLayout";

/* "Stuff" as lines of one tree: folders in folders, with channels, products, files, pages,
   apps, websites and lists side by side in them, as if they were all kinds of files.

   There used to be the headings Products, Channels and Files in it, each with its own in
   it. People had to know which kind of thing something was to find it, and what they had
   put in a folder was apart from the rest of its kind. Now nothing is under its kind.

   Everything is in it exactly once. The server keeps only where people put something, see
   server/stuff/. What nobody put anywhere is loose: at the top, after what has a place
   there. So what is new shows up by itself, and taking something out of a folder is
   forgetting its place.

   Folders of Files hold everything too, first what people put there and then the files
   that Files has in it. Pages hold only pages, as in Files, because what is in one shows
   on the page too. */

/** Where someone put something. */
export interface Place {
  /** Its kind and id, such as "channel:bugs". Folders are "folder:<id>". */
  id: string;
  /** A folder, also "file:<id>" for one of Files. Null at the top. */
  parentId: string | null;
  position: number;
  /** Only folders have one. */
  title: string;
  /** When true on a Stuff folder, visible only to `ownerId` and `memberIds`. */
  private?: boolean;
  ownerId?: string;
  memberIds?: string[];
}

/** Something that can have a place, other than files and folders. */
export interface Thing {
  id: string;
  title: string;
  /** Its order among what is loose at the top. Without one it shows only where someone
      puts it: a list, for example, is in its channel. */
  loose?: number;
  /** Someone hid it, so it is nowhere. Its place is kept for when it shows again. */
  hidden?: boolean;
  /** Someone hid all of its kind from the top, such as the channels. In a folder it still
      shows: whoever put it there wanted it there. */
  onlyInFolders?: boolean;
  /** Nested lines that belong only to this thing on this device, such as coding sessions
      under a product. They follow it everywhere and cannot be moved on their own. */
  children?: readonly Thing[];
}

export interface Entry<T> {
  id: string;
  title: string;
  /** Null for what nobody gave a place: what is loose, and files in their own folder. */
  position: number | null;
  thing?: T;
  file?: HqFile;
  /** In its folder in Files, so Files decides about its order. */
  nested?: boolean;
}

export interface StuffTree<T extends Thing = Thing> {
  /** Without what Files has in its folders, see `childrenOf`. */
  inside: Map<string | null, Entry<T>[]>;
  /** What each is in here, also where that is nowhere on the screen. */
  parentOf: Map<string, string | null>;
  /** Those that count, see `shownPlaces`. */
  places: Map<string, Place>;
  things: Map<string, T>;
  files: Files;
}

export interface StuffRow<T extends Thing = Thing> extends Entry<T> {
  key: string;
  depth: number;
  /** The folder or page around it. */
  inside: string | null;
  /** Null when there is nothing to open. */
  open: boolean | null;
}

export const isFolder = (id: string) => id.startsWith("folder:");
export const isFileId = (id: string) => id.startsWith("file:");

const refOf = (id: string) => id.slice(id.indexOf(":") + 1);
export const fileThingId = (file: Pick<HqFile, "id">) => `file:${file.id}`;
export const fileOf = (files: Files, id: string | null) =>
  id && isFileId(id) ? files[refOf(id)] : undefined;

/** The folder of Files that this is, if it is one that shows. */
export function filesFolder(files: Files, id: string | null) {
  const file = fileOf(files, id);
  return file?.kind === "folder" && isListed(files, file) ? file : undefined;
}

/** Whether other things can be put in it. */
export const holds = ({ files }: Pick<StuffTree, "files">, id: string) =>
  isFolder(id) || filesFolder(files, id) !== undefined;

/**
 * The places that count: not those in a folder of Files that is gone, in the trash or not
 * theirs to see. What was in it is loose again, so that nothing is lost with it, and there
 * again once the folder is. Folders made in it go along with it.
 *
 * At the top a place is only an order. It does not take a file out of its folder in Files:
 * somebody who then moved it into one there would still have it at the top as well.
 */
function shownPlaces(places: Place[], files: Files): Map<string, Place> {
  const byId = new Map(places.map((p) => [p.id, p]));
  const shows = new Map<string, boolean>();
  const isShown = ({ id, parentId }: Place): boolean => {
    const known = shows.get(id);
    if (known !== undefined) return known;
    // Until it is known otherwise, so that this ends whatever the server says.
    shows.set(id, false);
    const folder = parentId && isFolder(parentId) ? byId.get(parentId) : null;
    const answer =
      parentId === null
        ? !(fileOf(files, id) && shownIn(files, refOf(id)))
        : folder
          ? isShown(folder)
          : Boolean(filesFolder(files, parentId));
    shows.set(id, answer);
    return answer;
  };
  return new Map([...byId].filter(([, place]) => isShown(place)));
}

export function stuffTree<T extends Thing>(
  things: T[],
  places: Place[],
  files: Files,
  /** Whether files show that nobody put in a folder. */
  looseFiles = true,
): StuffTree<T> {
  const tree: StuffTree<T> = {
    inside: new Map(),
    parentOf: new Map(),
    places: shownPlaces(places, files),
    things: new Map(things.map((t) => [t.id, t])),
    files,
  };
  const add = (parentId: string | null, entry: Entry<T>) => {
    const list = tree.inside.get(parentId);
    if (list) list.push(entry);
    else tree.inside.set(parentId, [entry]);
    tree.parentOf.set(entry.id, parentId);
    for (const child of entry.thing?.children ?? [])
      tree.parentOf.set(child.id, entry.id);
  };
  for (const { id, parentId, position, title } of tree.places.values()) {
    const file = fileOf(files, id);
    const thing = tree.things.get(id);
    if (isFolder(id)) add(parentId, { id, position, title });
    else if (thing?.hidden) continue;
    else if (parentId === null && (file ? !looseFiles : thing?.onlyInFolders))
      continue;
    else if (thing) add(parentId, { id, position, title: thing.title, thing });
    else if (file && isListed(files, file))
      add(parentId, { id, position, title: file.title, file });
  }
  for (const list of tree.inside.values()) list.sort(byPosition);
  // Folders first, as people look for the folder before they look for what is in it.
  const loose = looseFiles ? listedIn(files, null) : [];
  const addFiles = (some: HqFile[]) => {
    for (const file of some) {
      const id = fileThingId(file);
      if (!tree.places.has(id))
        add(null, { id, title: file.title, position: null, file });
    }
  };
  addFiles(loose.filter((f) => f.kind === "folder"));
  const byOrder = (a: T, b: T) => (a.loose ?? 0) - (b.loose ?? 0);
  for (const thing of things.toSorted(byOrder)) {
    const { id, title } = thing;
    if (isLoose(thing) && !tree.places.has(id))
      add(null, { id, title, position: null, thing });
  }
  addFiles(loose.filter((f) => f.kind !== "folder"));

  /* The server puts no folder in itself. But Files knows nothing of Stuff, and can move
     a folder into one that is in it here, or somebody does not see the folder between two
     others and has them in another order. Everything in there would be nowhere, or in
     itself without end. So the folder that is in one of Files goes to the top. */
  const looped = [...tree.places.values()].find(
    ({ id, parentId }) =>
      parentId &&
      isFileId(parentId) &&
      isFolder(id) &&
      containersOf(tree, parentId).includes(id),
  );
  if (!looped) return tree;
  return stuffTree(
    things,
    places.map((p) => (p.id === looped.id ? { ...p, parentId: null } : p)),
    files,
    looseFiles,
  );
}

const isLoose = ({ loose, hidden, onlyInFolders }: Thing) =>
  loose !== undefined && !hidden && !onlyInFolders;

const byPosition = (a: Entry<Thing>, b: Entry<Thing>) =>
  (a.position ?? 0) - (b.position ?? 0) || (a.id < b.id ? -1 : 1);

/** Whether a file shows in its own folder in Files. One that people put somewhere shows
    only there. It showed in both, looked like a copy, and whoever deleted that lost the
    file. On the screen of its folder and in "All files" it is always there. */
export const showsInFiles = (tree: StuffTree, file: HqFile) =>
  !tree.places.has(fileThingId(file));

/** What shows in something: what people put there, then what Files or the thing itself
    has in it. */
function childrenOf<T extends Thing>(
  tree: StuffTree<T>,
  id: string | null,
): Entry<T>[] {
  const here = tree.inside.get(id) ?? [];
  const file = fileOf(tree.files, id);
  const own = file
    ? listedIn(tree.files, file.id).filter((f) => showsInFiles(tree, f))
    : [];
  const thing = id ? tree.things.get(id) : undefined;
  const kids = (thing?.children ?? []) as readonly T[];
  if (!own.length && !kids.length) return here;
  return [
    ...here,
    ...own.map((f) => ({
      id: fileThingId(f),
      title: f.title,
      position: null,
      file: f,
      nested: true,
    })),
    ...kids.map((child) => ({
      id: child.id,
      title: child.title,
      position: null,
      thing: child,
      nested: true,
    })),
  ];
}

/** The lines on the screen: everything whose parents are all open. */
export function stuffRows<T extends Thing>(
  tree: StuffTree<T>,
  isOpen: (id: string) => boolean,
): StuffRow<T>[] {
  const rows: StuffRow<T>[] = [];
  const add = (inside: string | null, depth: number, path: string) => {
    for (const entry of childrenOf(tree, inside)) {
      const key = `${path}/${entry.id}`;
      const open = childrenOf(tree, entry.id).length ? isOpen(entry.id) : null;
      rows.push({ ...entry, key, depth, inside, open });
      if (open) add(entry.id, depth + 1, key);
    }
  };
  add(null, 0, "");
  return rows;
}

/** What something is in, first where it shows. A file that was put somewhere is in its
    folder in Files as well, and that must not be in it either. */
function around(tree: StuffTree, id: string): string[] {
  const here = tree.parentOf.get(id);
  const file = fileOf(tree.files, id);
  const folder = file && shownIn(tree.files, file.id);
  return [...(here ? [here] : []), ...(folder ? [`file:${folder}`] : [])];
}

/** Everything around it, by any way up. */
export function allAround(tree: StuffTree, id: string): Set<string> {
  const found = new Set<string>();
  const add = (at: string) => {
    for (const up of around(tree, at)) {
      if (found.has(up)) continue;
      found.add(up);
      add(up);
    }
  };
  add(id);
  return found;
}

/** Whether one thing is another, or somewhere in it. */
export const isWithin = (
  tree: StuffTree,
  id: string | null,
  container: string,
) => id !== null && (id === container || allAround(tree, id).has(container));

/** What it is in on the screen, from the inside out. */
export function containersOf(tree: StuffTree, id: string): string[] {
  const out: string[] = [];
  for (
    let [at] = around(tree, id);
    at && !out.includes(at);
    [at] = around(tree, at)
  )
    out.push(at);
  return out;
}

/**
 * The folder of Files that something is or is in, also through folders that were made
 * here. It decides who sees what is made there.
 */
export function folderAround(tree: StuffTree, id: string | null) {
  if (id === null) return undefined;
  for (const at of [id, ...containersOf(tree, id)]) {
    const folder = filesFolder(tree.files, at);
    if (folder) return folder;
  }
  return undefined;
}

/** Whether something is at the top by itself, so that it needs no place there. Not yet
    known here is a channel that was just made. */
export const comesBack = (tree: StuffTree, id: string) => {
  if (isFileId(id) || id.startsWith("channel:")) return true;
  const thing = tree.things.get(id);
  return thing?.loose !== undefined || thing?.onlyInFolders === true;
};

/** Whether it can be taken out: of its folder, or off the top when only someone put it
    there. A folder that was made here is deleted instead. */
export const canGoBack = (tree: StuffTree, id: string) => {
  const place = tree.places.get(id);
  if (!place || isFolder(id)) return false;
  return place.parentId !== null || !comesBack(tree, id);
};

/** What something can go before or after there. Files in their own folder have the order of
    Files, see `childrenOf`. */
const ordered = (tree: StuffTree, parentId: string | null) =>
  tree.inside.get(parentId) ?? [];

/** A new place. `makesRoom` is one that only gets another order, because there was no room
    beside it. The server leaves it in its folder when it is in one: someone who does not
    see that folder has it at the top, and took it out by moving something else there. */
export type Move = Omit<Place, "title"> & { makesRoom: boolean };

/**
 * The places that put things somewhere.
 *
 * What is loose comes after everything with a place. So for something to go behind that,
 * all that is loose before it gets a place too, in the order it has.
 *
 * @param before what they go in front of. Null puts them behind everything, and leaving it
 *   out behind what has a place
 */
export function movesTo(
  tree: StuffTree,
  ids: string[],
  parentId: string | null,
  before?: string | null,
): Move[] {
  const beside = ordered(tree, parentId).filter((e) => !ids.includes(e.id));
  const placed = beside.filter((e) => e.position !== null);
  const found = beside.findIndex((e) => e.id === before);
  const at =
    before === undefined ? placed.length : found < 0 ? beside.length : found;
  const settled = beside.slice(placed.length, at).map((e) => e.id);
  return placesAt(
    placed,
    [...settled, ...ids],
    Math.min(at, placed.length),
  ).map((p) => ({ ...p, parentId, makesRoom: !ids.includes(p.id) }));
}

/** What comes after something in the order, once `moving` are gone from it. */
export function nextTo(
  tree: StuffTree,
  id: string,
  moving: string[],
): string | null {
  const list = ordered(tree, tree.parentOf.get(id) ?? null);
  const after = list.slice(list.findIndex((e) => e.id === id) + 1);
  return after.find((e) => !moving.includes(e.id))?.id ?? null;
}

/** The places after moving it up or down by one. Null when it is already there. */
export function movesBy(tree: StuffTree, id: string, by: 1 | -1) {
  const parentId = tree.parentOf.get(id) ?? null;
  const list = ordered(tree, parentId);
  const at = list.findIndex((e) => e.id === id);
  if (at < 0 || !list[at + by]) return null;
  const before = by < 0 ? list[at - 1].id : (list[at + 2]?.id ?? null);
  return movesTo(tree, [id], parentId, before);
}

export interface Container {
  id: string;
  title: string;
  depth: number;
  /** What it is in, such as "company › finance". Empty at the top. */
  path: string;
}

/** Every folder, as they are in each other. */
export function containers(tree: StuffTree): Container[] {
  const out: Container[] = [];
  const add = (parentId: string | null, depth: number, path: string) => {
    for (const { id, title, file } of childrenOf(tree, parentId)) {
      if (!holds(tree, id)) continue;
      const name = file ? titleOf(file) : title;
      out.push({ id, title: name, depth, path });
      add(id, depth + 1, path ? `${path} › ${name}` : name);
    }
  };
  add(null, 0, "");
  return out;
}

/** What it is called, also when it was only just made. */
export function titleIn(tree: StuffTree, id: string): string {
  const file = fileOf(tree.files, id);
  if (file) return titleOf(file);
  return tree.places.get(id)?.title || tree.things.get(id)?.title || "";
}

/** What people put in a folder of Files, for its own screen, which has only what Files has
    in there. For folders that were made here, which have no screen, it is what is in
    those. */
export function putIn<T extends Thing>(
  tree: StuffTree<T>,
  folder: HqFile,
): Entry<T>[] {
  const from = (id: string): Entry<T>[] =>
    (tree.inside.get(id) ?? []).flatMap((e) => {
      if (isFolder(e.id)) return from(e.id);
      return e.file?.parentId === folder.id ? [] : [e];
    });
  return from(fileThingId(folder));
}

/** New messages by everything that they are in, for when that is closed. Nobody would
    know of them otherwise. */
export function countIn<T extends Thing>(
  tree: StuffTree<T>,
  of: (thing: T) => number,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const thing of tree.things.values()) {
    const count = tree.parentOf.has(thing.id) ? of(thing) : 0;
    if (count)
      for (const id of containersOf(tree, thing.id))
        counts.set(id, (counts.get(id) ?? 0) + count);
  }
  return counts;
}
