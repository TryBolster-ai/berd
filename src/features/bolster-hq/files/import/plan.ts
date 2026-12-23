import type { ZipEntry } from "./zip";

/* What an export becomes in HQ, worked out from the names of its files alone. Knows
   the exports of Notion, whose names end with an id, and takes everything else as
   folders with files: Google Drive, Obsidian or any other zip. */

export interface Item {
  /** Stands for the file in links until it has an id in HQ. */
  key: string;
  kind: "folder" | "page" | "database" | "file";
  title: string;
  parent: Item | null;
  /** Where it was, without the end that says what it is. For a page this is also the
      folder with what is in it. */
  path: string;
  /** Missing for a folder. */
  entry: ZipEntry | null;
}

export interface Plan {
  from: "notion" | "files";
  items: Item[];
  /** The item a link leads to, from the folder the link is in. */
  find: (href: string, folder: string) => Item | null;
}

const NOTION = /^(.*?)\s*\b([0-9a-f]{32})(_all)?$/;
const NOTION_PAGE =
  /^https:\/\/(?:www\.)?notion\.so\/(?:[^?]*[/-])?([0-9a-f]{32})(?:\?|$)/;
const JUNK =
  /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini|\.obsidian|\.git|\.trash)(\/|$)/i;

const cut = (path: string, at: number) =>
  at < 0 ? ["", path] : [path.slice(0, at), path.slice(at + 1)];
export const folderOf = (path: string) => cut(path, path.lastIndexOf("/"))[0];
const nameOf = (path: string) => cut(path, path.lastIndexOf("/"))[1];
const split = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0
    ? [name.slice(0, dot), name.slice(dot + 1).toLowerCase()]
    : [name, ""];
};
const withoutId = (name: string) => NOTION.exec(name)?.[1] ?? name;

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** `../a/b` as seen from `folder`. */
function resolve(href: string, folder: string) {
  const parts = href.startsWith("/") ? [] : folder.split("/").filter(Boolean);
  for (const part of href.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

export function planImport(all: ZipEntry[]): Plan {
  const entries = all.filter((e) => !JUNK.test(e.path));
  const isNotion = entries.some((e) => {
    const [stem, ext] = split(nameOf(e.path));
    return (ext === "md" || ext === "csv") && NOTION.test(stem);
  });
  const items: Item[] = [];
  const byPath = new Map<string, Item>();
  /** Notion links to its own web address, which ends with the id of the page. */
  const byNotionId = new Map<string, Item>();
  /** What a folder belongs to, by the path of the folder. */
  const owners = new Map<string, Item>();
  const add = (item: Omit<Item, "key" | "parent">) => {
    const made: Item = { ...item, key: `import-${items.length}`, parent: null };
    items.push(made);
    return made;
  };

  const paths = new Set(entries.map((e) => e.path));
  for (const entry of entries) {
    const name = nameOf(entry.path);
    const [stem, ext] = split(name);
    const path = entry.path.slice(0, entry.path.length - ext.length - 1);
    const isPage = ext === "md" || ext === "markdown";
    if (isPage || (isNotion && ext === "csv")) {
      // Notion writes a database twice: as it was on screen, and with every row.
      if (ext === "csv" && paths.has(`${path}_all.csv`)) continue;
      const base = path.replace(/_all$/, "");
      const title = isNotion ? withoutId(nameOf(base)) : stem;
      const item = add({
        kind: isPage ? "page" : "database",
        title,
        path: base,
        entry,
      });
      byPath.set(entry.path, item);
      const id = isNotion && NOTION.exec(nameOf(base))?.[2];
      if (id) byNotionId.set(id, item);
      if (!isPage) byPath.set(`${base}.csv`, item);
      owners.set(base, item);
      // Newer exports leave the id out of the name of the folder.
      const plain = [folderOf(base), title].filter(Boolean).join("/");
      if (!owners.has(plain)) owners.set(plain, item);
    } else
      byPath.set(
        entry.path,
        add({ kind: "file", title: name, path: entry.path, entry }),
      );
  }

  const ownerOf = (folder: string): Item | null => {
    if (!folder) return null;
    const known = owners.get(folder);
    if (known) return known;
    const made = add({
      kind: "folder",
      title: withoutId(nameOf(folder)),
      path: folder,
      entry: null,
    });
    owners.set(folder, made);
    made.parent = ownerOf(folderOf(folder));
    return made;
  };
  for (const item of [...items]) {
    const owner = ownerOf(folderOf(item.path));
    item.parent = owner === item ? null : owner;
  }

  // One folder around everything says nothing.
  const tops = items.filter((i) => !i.parent);
  if (tops.length === 1 && tops[0].kind === "folder") {
    items.splice(items.indexOf(tops[0]), 1);
    for (const i of items) if (i.parent === tops[0]) i.parent = null;
  }

  const byTitle = new Map(
    items.filter((i) => i.kind !== "folder").map((i) => [i.title, i]),
  );
  return {
    from: isNotion ? "notion" : "files",
    items,
    find(href, folder) {
      const [path] = decode(href).split("#");
      const id = NOTION_PAGE.exec(path)?.[1];
      if (id) return byNotionId.get(id) ?? null;
      if (!path || /^[a-z][\w+.-]*:/i.test(path)) return null;
      return (
        byPath.get(resolve(path, folder)) ??
        // Obsidian writes only the name, wherever the file is.
        byPath.get(path) ??
        (path.includes("/") ? null : byTitle.get(path)) ??
        null
      );
    },
  };
}
