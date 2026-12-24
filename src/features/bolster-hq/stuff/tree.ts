import { type Files, isListed, listedIn } from "../files/drive/tree";
import type { HqFile } from "../files/types";
import { placesAt } from "../lib/sidebarLayout";

/* "Stuff" as lines of a tree. The server keeps only where people put something, see
   server/stuff/. Everything else is where it comes from: channels under Channels, files
   under Files, pages and websites at the top. So what is new shows up by itself, and
   putting something back is forgetting its place.

   In one of HQ's own sections comes first what people put there, then what belongs
   there, in the order it has without Stuff. */

/** Where someone put something. */
export interface Place {
  /** Its kind and id, such as "channel:bugs". Folders are "folder:<id>". */
  id: string;
  /** A folder or section. Null at the top. */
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

interface Entry<T> {
  id: string;
  title: string;
  /** Null for what is in a section by itself, whose order is not kept here. */
  position: number | null;
  thing?: T;
  file?: HqFile;
}

export interface StuffTree<T extends Thing = Thing> {
  inside: Map<string | null, Entry<T>[]>;
  /** What each is in, also where that is nowhere on the screen. */
  parentOf: Map<string, string | null>;
  places: Map<string, Place>;
  things: Map<string, T>;
}

export interface StuffRow<T extends Thing = Thing> extends Entry<T> {
  /** A file can be in a folder of Stuff and in its own folder in Files. */
  key: string;
  depth: number;
  /** The folder or section around it, also for a file in a folder of Files. */
  inside: string | null;
  /** Null when there is nothing to open. */
  open: boolean | null;
  /** In a folder of Files, so Files decides about its place and order. */
  nested: boolean;
}

export const FILES = "section:files";
export const CHANNELS = "section:channels";
export const isFolder = (id: string) => id.startsWith("folder:");
export const isSection = (id: string) => id.startsWith("section:");
/** Whether other things can be put in it. */
export const holds = (id: string) => isFolder(id) || isSection(id);

export const fileThingId = (file: Pick<HqFile, "id">) => `file:${file.id}`;
const fileOf = (files: Files, id: string) =>
  id.startsWith("file:") ? files[id.slice("file:".length)] : undefined;

export function stuffTree<T extends Thing>(
  things: T[],
  places: Place[],
  files: Files,
): StuffTree<T> {
  const tree: StuffTree<T> = {
    inside: new Map(),
    parentOf: new Map(),
    places: new Map(places.map((p) => [p.id, p])),
    things: new Map(things.map((t) => [t.id, t])),
  };
  const add = (parentId: string | null, entry: Entry<T>) => {
    const list = tree.inside.get(parentId);
    if (list) list.push(entry);
    else tree.inside.set(parentId, [entry]);
    tree.parentOf.set(entry.id, parentId);
  };
  for (const { id, parentId, position, title } of places) {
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
  return tree;
}

const byPosition = (a: Entry<Thing>, b: Entry<Thing>) =>
  (a.position ?? 0) - (b.position ?? 0) || (a.id < b.id ? -1 : 1);

/** The lines on the screen: everything whose parents are all open. */
export function stuffRows<T extends Thing>(
  tree: StuffTree<T>,
  files: Files,
  isOpen: (id: string) => boolean,
): StuffRow<T>[] {
  const rows: StuffRow<T>[] = [];
  /** A file, with what is in it in Files. */
  const addFile = (
    entry: Entry<T>,
    file: HqFile,
    around: Around,
    nested = false,
  ) => {
    const inIt = listedIn(files, file.id);
    const open = inIt.length ? isOpen(file.id) : null;
    const key = `${around.key}/${entry.id}`;
    rows.push({ ...entry, ...around, key, open, nested });
    if (!open) return;
    for (const f of inIt)
      addFile(
        { id: fileThingId(f), title: f.title, position: null, file: f },
        f,
        { ...around, key, depth: around.depth + 1 },
        true,
      );
  };
  const add = (inside: string | null, depth: number, path: string) => {
    for (const entry of tree.inside.get(inside) ?? []) {
      const around = { key: path, inside, depth };
      if (entry.file) {
        addFile(entry, entry.file, around);
        continue;
      }
      const key = `${path}/${entry.id}`;
      const open = tree.inside.has(entry.id) ? isOpen(entry.id) : null;
      rows.push({ ...entry, ...around, key, open, nested: false });
      if (open) add(entry.id, depth + 1, key);
    }
  };
  add(null, 0, "");
  return rows;
}
type Around = Pick<StuffRow, "key" | "inside" | "depth">;

/** Whether one thing is another, or somewhere in it. */
export function isWithin(
  tree: StuffTree,
  id: string | null,
  container: string,
): boolean {
  const seen = new Set<string>();
  for (let at = id; at && !seen.has(at); at = tree.parentOf.get(at) ?? null) {
    if (at === container) return true;
    seen.add(at);
  }
  return false;
}

/** The folders and sections it is in, from the inside out. */
export function containersOf(tree: StuffTree, id: string): string[] {
  const out: string[] = [];
  for (
    let at = tree.parentOf.get(id);
    at && !out.includes(at);
    at = tree.parentOf.get(at)
  )
    out.push(at);
  return out;
}

/** Whether something is there without anyone having put it there. */
export const isHome = (
  tree: StuffTree,
  id: string,
  container: string | null,
) => {
  if (id.startsWith("file:")) return container === FILES;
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
): Omit<Place, "title">[] {
  const beside = ordered(tree, parentId).filter((e) => !ids.includes(e.id));
  const at = beside.findIndex((e) => e.id === before);
  return placesAt(beside, ids, at < 0 ? beside.length : at).map((p) => ({
    ...p,
    parentId,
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

/** All folders and sections, as they are in each other. */
export function containers(
  tree: StuffTree,
): { id: string; title: string; depth: number }[] {
  const out: ReturnType<typeof containers> = [];
  const add = (parentId: string | null, depth: number) => {
    for (const { id, title } of tree.inside.get(parentId) ?? []) {
      if (!holds(id)) continue;
      out.push({ id, title, depth });
      add(id, depth + 1);
    }
  };
  add(null, 0);
  return out;
}
