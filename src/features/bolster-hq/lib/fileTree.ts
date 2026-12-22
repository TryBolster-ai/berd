import type { BrainDoc } from "../types";

export type FileTreeNode =
  | { kind: "folder"; id: string; name: string; children: FileTreeNode[] }
  | { kind: "file"; id: string; doc: BrainDoc };

/* Folders come from each document's real path in the brain repository, so the
   sidebar matches what is in Git. Folders sort above files; both alphabetical. */
export function buildFileTree(docs: BrainDoc[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  for (const doc of docs) {
    const folders = doc.path.split("/").slice(0, -1);
    let siblings = root;
    let id = "";
    for (const name of folders) {
      id = id ? `${id}/${name}` : name;
      let folder = siblings.find(
        (n): n is Extract<FileTreeNode, { kind: "folder" }> =>
          n.kind === "folder" && n.id === id,
      );
      if (!folder) {
        folder = { kind: "folder", id, name: folderLabel(name), children: [] };
        siblings.push(folder);
      }
      siblings = folder.children;
    }
    siblings.push({ kind: "file", id: doc.path, doc });
  }
  return sortNodes(root);
}

/* Titles can repeat, so a new page never takes a path that is already used:
   saving over another page would silently replace it. */
export function newPagePath(title: string, taken: Iterable<string>): string {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "untitled";
  const used = new Set(taken);
  let path = `pages/${slug}.md`;
  for (let n = 2; used.has(path); n += 1) path = `pages/${slug}-${n}.md`;
  return path;
}

function folderLabel(name: string): string {
  const words = name.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function sortNodes(nodes: FileTreeNode[]): FileTreeNode[] {
  const label = (n: FileTreeNode) =>
    n.kind === "folder" ? n.name : n.doc.title;
  return nodes
    .map((n) =>
      n.kind === "folder" ? { ...n, children: sortNodes(n.children) } : n,
    )
    .sort((a, b) =>
      a.kind === b.kind
        ? label(a).localeCompare(label(b))
        : a.kind === "folder"
          ? -1
          : 1,
    );
}
