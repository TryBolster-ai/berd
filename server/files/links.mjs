import * as Y from "yjs";
import { ME } from "./database/shared/index.mjs";
import { fileIn, fileLinked } from "./pageLinks.mjs";
import { isTemplate } from "./templates/marker.mjs";

const MAX_TEXT = 200;

const textOf = (node) =>
  node.type === "text"
    ? node.text
    : node.type === "mention"
      ? `@${node.attrs.label}`
      : (node.content ?? []).map(textOf).join("");

/** Every file and person in a page, once for each block they are in. */
function pointers(doc) {
  const found = new Map();
  const add = (kind, target, block, text) =>
    found.set(`${kind} ${target} ${block}`, { kind, target, block, text });
  const walk = (node, block, around) => {
    const id = node.attrs?.blockId ?? block;
    const text = node.content?.some((n) => n.type === "text") ? node : around;
    const file = fileIn(node) ?? fileLinked(node);
    if (file) add("file", file, id, "");
    const { kind, id: whom } = node.type === "mention" ? node.attrs : {};
    // In a template: whoever will use it, who is nobody yet.
    if (kind === "person" && whom !== ME)
      add("person", whom, id, textOf(text).slice(0, MAX_TEXT));
    for (const n of node.content ?? []) walk(n, id, text);
  };
  walk(doc, "", doc);
  return found;
}

/** Who put each person in the page, by the client that wrote the mention. */
function writers(fragment, people) {
  const by = new Map();
  const visit = (node) => {
    if (!(node instanceof Y.XmlElement || node instanceof Y.XmlFragment))
      return;
    if (node.nodeName === "mention" && node._item)
      by.set(
        node.getAttribute("id"),
        people.get(String(node._item.id.client))?.replace(/^agent:/, ""),
      );
    for (const child of node.toArray()) visit(child);
  };
  visit(fragment);
  return by;
}

/**
 * What pages point to: "Linked from" on every file, and a notice for whoever is
 * mentioned.
 *
 * Kept up to date with the page's history and not with every key, so someone who
 * picks the wrong name and deletes it right away bothers nobody.
 */
export function createLinks({ db, lookup, notices }) {
  return {
    /**
     * @param page who wrote what: `{ fragment, people }`. Without it nobody is told,
     *   as for a copy or an import, where the mentions are not new.
     */
    async record(fileId, doc, page = null) {
      const now = pointers(doc);
      const rows = await db.queryAll(
        "SELECT * FROM hq_page_links WHERE file_id = ?",
        [fileId],
      );
      const before = new Set(
        rows.map((r) => `${r.kind} ${r.target_id} ${r.block_id}`),
      );
      // Mentions stay when they are deleted, or undo and redo would send one again.
      for (const r of rows)
        if (r.kind === "file" && !now.has(`file ${r.target_id} ${r.block_id}`))
          await db.exec(
            "DELETE FROM hq_page_links WHERE file_id = ? AND kind = ? AND target_id = ? AND block_id = ?",
            [fileId, r.kind, r.target_id, r.block_id],
          );
      const mentioned = [];
      for (const [key, { kind, target, block, text }] of now) {
        if (before.has(key)) continue;
        await db.exec(
          "INSERT INTO hq_page_links (file_id, kind, target_id, block_id) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
          [fileId, kind, target, block],
        );
        if (kind === "person") mentioned.push({ target, block, text });
      }
      if (!page || mentioned.length === 0) return;
      const by = writers(page.fragment, page.people);
      const canSee = (
        await lookup.accessTo(await lookup.withParents(fileId))
      ).canSee(fileId);
      for (const { target, block, text } of mentioned)
        if (by.get(target) && canSee(target))
          await notices.send(by.get(target), fileId, [target], "mention", {
            text,
            blockId: block,
          });
    },

    /** The pages that point to a file, of those this person may open. Not templates,
        which lists leave out too. */
    async to(userId, id) {
      const { file } = await lookup.open(userId, id);
      const rows = await db.queryAll(
        "SELECT DISTINCT file_id FROM hq_page_links WHERE kind = 'file' AND target_id = ?",
        [file.id],
      );
      const out = [];
      for (const { file_id: page } of rows) {
        // The page it is in is already in its path.
        if (page === file.id || page === file.parent_id) continue;
        const found = await lookup.open(userId, page).catch(() => null);
        if (
          found &&
          !found.trashed &&
          !found.access.onlyAsAdmin(userId, page) &&
          !found.parents.some(isTemplate)
        )
          out.push(page);
      }
      return out;
    },
  };
}
