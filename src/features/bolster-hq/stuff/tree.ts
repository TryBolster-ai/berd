import { type Files, isListed, listedIn, shownIn } from "../files/drive/tree";
import { type HqFile, titleOf } from "../files/types";
import { placesAt } from "../lib/sidebarLayout";

/* "Stuff" as lines of a tree. The server keeps only where people put something, see
   server/stuff/. Everything else is where it comes from: channels under Channels, files
   under Files, pages and websites at the top. So what is new shows up by itself, and
   putting something back is forgetting its place.

   Everything can be in every folder: those made here, HQ's own sections and the folders
   of Files. The last used to hold only files, so that the channel of finance could not be
   in the folder "finance", where the rest of finance was. Pages hold only pages, as in
   Files, because what is in one shows on the page too.

   In a section and in a folder of Files comes first what people put there, then what
   belongs there, in the order it has without Stuff. */

/** Where someone put something. */
export interface Place {
  /** Its kind and id, such as "channel:bugs". Folders are "folder:<id>". */
  id: string;
  /** A folder, also "file:<id>" for one of Files, or a section. Null at the top. */
  parentId: string | null;
  position: number;
  /** Only folders have one. */
  title: string;
}

/** Something that can have a place, other than files and folders. */
export interface Thing {
  id: string;
  title: string;
  /** Where it is until someone puts it elsewhere. Without one it does not show by
      itself: a list, for example, is in its channel. */
  home?: string | null;
  /** Among what else is at the top by itself. */
  position?: number;
  /** Someone hid it, so it is nowhere, with everything in it. Its place is kept for
      when it shows again. */
  hidden?: boolean;
}

export interface Entry<T> {
  id: string;
  title: string;
  /** Null for what is there by itself, whose order is not kept here. */
  position: number | null;
  thing?: T;
  file?: HqFile;
  /** In its folder in Files, so Files decides about its place and order. */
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
  /** A file can be in a folder of Stuff and in its own folder in Files. */
  key: string;
  depth: number;
  /** The folder, section or page around it. */
  inside: string | null;
  /** Null when there is nothing to open. */
  open: boolean | null;
}

export const FILES = "section:files";
export const CHANNELS = "section:channels";
export const isFolder = (id: string) => id.startsWith("folder:");
export const isSection = (id: string) => id.startsWith("section:");
export const isFileId = (id: string) => id.startsWith("file:");

export const fileThingId = (file: Pick<HqFile, "id">) => `file:${file.id}`;
export const fileOf = (files: Files, id: string | null) =>
  id && isFileId(id) ? files[id.slice("file:".length)] : undefined;

/** The folder of Files that this is, if it is one that shows. */
export function filesFolder(files: Files, id: string | null) {
  const file = fileOf(files, id);
  return file?.kind === "folder" && isListed(files, file) ? file : undefined;
}

/** Whether other things can be put in it. */
export const holds = ({ files }: Pick<StuffTree, "files">, id: string) =>
  isFolder(id) || isSection(id) || filesFolder(files, id) !== undefined;

/**
 * The places that count: not those in a folder of Files that is gone, in the trash or not
 * theirs to see. What was in it is back where it comes from, so that nothing is lost with
 * it, and there again once the folder is. Folders made in it go along with it.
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
      parentId === null ||
      isSection(parentId) ||
      (folder ? isShown(folder) : Boolean(filesFolder(files, parentId)));
    shows.set(id, answer);
    return answer;
  };
  return new Map([...byId].filter(([, place]) => isShown(place)));
}

export function stuffTree<T extends Thing>(
  things: T[],
  places: Place[],
  files: Files,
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
  };
  for (const { id, parentId, position, title } of tree.places.values()) {
    const file = fileOf(files, id);
    const thing = tree.things.get(id);
    if (isFolder(id)) add(parentId, { id, position, title });
    else if (thing?.hidden) continue;
    else if (thing) add(parentId, { id, position, title: thing.title, thing });
    else if (file && isListed(files, file))
      add(parentId, { id, position, title: file.title, file });
  }
  for (const list of tree.inside.values()) list.sort(byPosition);
  for (const thing of things)
    if (thing.home !== undefined && !thing.hidden && !tree.places.has(thing.id))
      add(thing.home, {
        id: thing.id,
        title: thing.title,
        position: thing.home === null ? (thing.position ?? 0) : null,
        thing,
      });
  tree.inside.get(null)?.sort(byPosition);
  for (const file of listedIn(files, null)) {
    const id = fileThingId(file);
    if (!tree.places.has(id))
      add(FILES, { id, title: file.title, position: null, file });
  }

  /* The server puts no folder in itself. But Files knows nothing of Stuff, and can move
     a folder into one that is in it here, or somebody does not see the folder between two
     others and has them in another order. Everything in there would be nowhere, or in
     itself without end. So the folder that is in one of Files goes to the top. */
  const looped = [...tree.places.values()].find(
    ({ id, parentId }) =>
      parentId &&
      isFileId(parentId) &&
      (isFolder(id) || isSection(id)) &&
      isWithin(tree, parentId, id),
  );
  if (!looped) return tree;
  return stuffTree(
    things,
    places.map((p) => (p.id === looped.id ? { ...p, parentId: null } : p)),
    files,
  );
}

const byPosition = (a: Entry<Thing>, b: Entry<Thing>) =>
  (a.position ?? 0) - (b.position ?? 0) || (a.id < b.id ? -1 : 1);

/**
 * Whether a file shows in its own folder in Files. One that people put in a folder that was
 * made in there does not: it was in the same folder twice, looked like a copy, and whoever
 * deleted that lost the file.
 *
 * Put anywhere else it shows in both, far from each other. At the top of Files it shows
 * only until it is put somewhere, see `stuffTree`.
 */
export function showsInFiles(tree: StuffTree, file: HqFile): boolean {
  const place = tree.places.get(fileThingId(file));
  if (!place) return true;
  const folder = shownIn(tree.files, file.id);
  return folder !== null && !isWithin(tree, place.parentId, `file:${folder}`);
}

/** What shows in something: what people put there, and after that what Files has in it. */
function childrenOf<T extends Thing>(
  tree: StuffTree<T>,
  id: string | null,
): Entry<T>[] {
  const here = tree.inside.get(id) ?? [];
  const file = fileOf(tree.files, id);
  const own = file
    ? listedIn(tree.files, file.id).filter((f) => showsInFiles(tree, f))
    : [];
  if (!own.length) return here;
  return [
    ...here,
    ...own.map((f) => ({
      id: fileThingId(f),
      title: f.title,
      position: null,
      file: f,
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

/** What something is in, first where someone put it or where it belongs. A file that was
    put somewhere is in its folder in Files as well. */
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

/** What it is in, from the inside out, where it shows first. */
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
 *
 * Not through a section: that is there for everyone, also with what is in it, wherever
 * someone put it. A dialog said that only who can open the private folder around Channels
 * sees the name of a new folder in there, and everybody did.
 */
export function folderAround(tree: StuffTree, id: string | null) {
  if (id === null) return undefined;
  for (const at of [id, ...containersOf(tree, id)]) {
    if (isSection(at)) return undefined;
    const folder = filesFolder(tree.files, at);
    if (folder) return folder;
  }
  return undefined;
}

/** Whether something is there without anyone having put it there. */
export const isHome = (
  tree: StuffTree,
  id: string,
  container: string | null,
) => {
  if (isFileId(id)) return container === FILES;
  // Also one that was just made and is not in the tree yet.
  if (id.startsWith("channel:")) return container === CHANNELS;
  return tree.things.get(id)?.home === container;
};

/** Whether someone put it somewhere else than where it comes from, or in front of what
    belongs there. A folder comes from nowhere, and at the top there is only an order. */
export const canGoBack = (tree: StuffTree, id: string) => {
  const place = tree.places.get(id);
  if (!place || isFolder(id)) return false;
  return place.parentId !== null || !isHome(tree, id, null);
};

/** What has a place in the order there, so that something can go before or after it. */
const ordered = (tree: StuffTree, parentId: string | null) =>
  (tree.inside.get(parentId) ?? []).filter((e) => e.position !== null);

/** A new place. `makesRoom` is one that only gets another order, because there was no room
    beside it. The server leaves it in its folder when it is in one: someone who does not
    see that folder has it at the top, and took it out by moving something else there. */
export type Move = Omit<Place, "title"> & { makesRoom: boolean };

/**
 * The places that put things somewhere.
 *
 * @param before what they go in front of. Null puts them last
 */
export function movesTo(
  tree: StuffTree,
  ids: string[],
  parentId: string | null,
  before: string | null = null,
): Move[] {
  const beside = ordered(tree, parentId).filter((e) => !ids.includes(e.id));
  const at = beside.findIndex((e) => e.id === before);
  return placesAt(beside, ids, at < 0 ? beside.length : at).map((p) => ({
    ...p,
    parentId,
    makesRoom: !ids.includes(p.id),
  }));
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
  /** What it is in, such as "Files › finance". Empty at the top. */
  path: string;
}

/** Everything that things can be put in, as it is in each other. A folder that shows
    twice is there once. */
export function containers(tree: StuffTree): Container[] {
  const out = new Map<string, Container>();
  const add = (parentId: string | null, depth: number, path: string) => {
    for (const { id, title, file } of childrenOf(tree, parentId)) {
      if (!holds(tree, id) || out.has(id)) continue;
      const name = file ? titleOf(file) : title;
      out.set(id, { id, title: name, depth, path });
      add(id, depth + 1, path ? `${path} › ${name}` : name);
    }
  };
  add(null, 0, "");
  return [...out.values()];
}

/** What it is called, also when it was only just made. */
export function titleIn(tree: StuffTree, id: string): string {
  const file = fileOf(tree.files, id);
  if (file) return titleOf(file);
  return tree.places.get(id)?.title || tree.things.get(id)?.title || "";
}

/** What people put in a folder of Files, for its own screen, which has only what Files has
    in there. For what has no screen itself, folders that were made here and Channels, it is
    what is in those. */
export function putIn<T extends Thing>(
  tree: StuffTree<T>,
  folder: HqFile,
): Entry<T>[] {
  const from = (id: string): Entry<T>[] =>
    (tree.inside.get(id) ?? []).flatMap((e) => {
      if (isFolder(e.id) || e.id === CHANNELS) return from(e.id);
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
      for (const id of allAround(tree, thing.id))
        counts.set(id, (counts.get(id) ?? 0) + count);
  }
  return counts;
}
