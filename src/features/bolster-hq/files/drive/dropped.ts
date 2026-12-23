/* What someone brings from their computer: files, and folders with everything in
   them. */

export interface Brought {
  /** The folders it is in, starting with the one that was dropped or chosen. */
  path: string[];
  /** Null for a folder with nothing in it, which is still made. */
  file: File | null;
}

/** Files that Windows and macOS leave in folders, which nobody meant to bring. */
const JUNK = new Set([".ds_store", "thumbs.db", "desktop.ini", "__macosx"]);
const isJunk = (name: string) => JUNK.has(name.toLowerCase());

const fileOf = (entry: FileSystemFileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject));

const entriesIn = async (folder: FileSystemDirectoryEntry) => {
  const reader = folder.createReader();
  const all: FileSystemEntry[] = [];
  // Chrome gives at most 100 at a time, and none when it is done.
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (some.length === 0) return all;
    all.push(...some);
  }
};

async function walk(
  entry: FileSystemEntry,
  path: string[],
): Promise<Brought[]> {
  if (isJunk(entry.name)) return [];
  if (entry.isFile)
    return [{ path, file: await fileOf(entry as FileSystemFileEntry) }];
  const inner = [...path, entry.name];
  const inside: Brought[] = [];
  for (const child of await entriesIn(entry as FileSystemDirectoryEntry))
    inside.push(...(await walk(child, inner)));
  return inside.length ? inside : [{ path: inner, file: null }];
}

/**
 * Reads a drop, folders included.
 *
 * Call it within the drop event: the browser empties the list right after, which is
 * why the entries are taken before anything waits.
 */
export async function readDrop(data: DataTransfer): Promise<Brought[]> {
  const entries = [...data.items]
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry?.() ?? null);
  const files = [...data.files];
  if (entries.length === 0 || entries.includes(null)) return fromFiles(files);
  const lists = await Promise.all(
    entries.map((e) => walk(e as FileSystemEntry, [])),
  );
  return lists.flat();
}

/** From a file button, or a folder button, which gives each file its path. */
export const fromFiles = (files: File[]): Brought[] =>
  files
    .map((file) => ({
      path: (file.webkitRelativePath || "").split("/").slice(0, -1),
      file,
    }))
    .filter(({ path, file }) => !isJunk(file.name) && !path.some(isJunk));

/** Opens the computer's own window to choose files. Stays silent when they close
    it. */
export const chooseFiles = ({
  folder = false,
  multiple = true,
  accept = "",
} = {}) =>
  new Promise<File[]>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = accept;
    input.webkitdirectory = folder;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });

/** A copied picture has no name of its own. The day and time tell it apart from
    the last one. */
export function nameCopied(file: File, now = new Date()): File {
  if (file.name && file.name !== "image.png") return file;
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const time = `${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  return new File([file], `Pasted image ${day} at ${time}.png`, {
    type: file.type,
  });
}
