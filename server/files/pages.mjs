import * as Y from "yjs";
import { prosemirrorToYXmlFragment } from "@tiptap/y-tiptap";
import { PAGE_FORMAT } from "../shared/page/extensions.mjs";
import {
  emptyPage,
  pageSchema,
  pageToMarkdown,
  pageToText,
  readPage,
} from "../shared/page/format.mjs";
import { atLeast } from "./access.mjs";
import { blameOf, clientsIn } from "./blame.mjs";
import { FileError } from "./errors.mjs";
import { contentOf, FRAGMENT, mergeInto } from "./pageMerge.mjs";
import { checkAdded, stateOf } from "./pageRules.mjs";
import { readMarkdown } from "./reading/markdown.mjs";
import { applySuggestion } from "./suggestedOnly.mjs";

/* Typing reaches the others at once. The history, search and the company brain
   follow when there is a pause, or every so often when there is none. */
const PAUSE_MS = 3_000;
const LONGEST_MS = 20_000;
/* What an agent wrote for someone is marked as the agent's in the history. */
const AGENT = "agent:";
/* A page nobody touched for this long is read again when it is next needed. */
const IDLE_MS = 10 * 60_000;

const toBase64 = (bytes) => Buffer.from(bytes).toString("base64");
const fromBase64 = (text) =>
  new Uint8Array(Buffer.from(String(text), "base64"));

/**
 * What `change` did to the page, as one update, or null when it did nothing.
 *
 * The difference to an earlier state does not tell: it always has everything that was
 * ever deleted in it. Whoever only opened a page was then in its history as someone who
 * had changed it.
 */
function changesBy(doc, change) {
  const before = Y.encodeStateVector(doc);
  const updates = [];
  const add = (update) => updates.push(update);
  doc.on("update", add);
  try {
    change();
  } finally {
    doc.off("update", add);
  }
  // It builds on something that has not arrived yet, which Yjs keeps apart until then.
  const { pendingStructs, pendingDs } = doc.store;
  if (pendingStructs || pendingDs) return Y.encodeStateAsUpdate(doc, before);
  return updates.length > 0 ? Y.mergeUpdates(updates) : null;
}

/** Another server stored something of this page in the same moment. Whoever asked tries
    again, and gets the page with that in it. */
const elsewhere = () =>
  new FileError("Someone changed this page at the same moment. Try again", 503);

/**
 * Pages, which several people and agents can change at the same moment.
 *
 * Every change is a Yjs update. They merge in any order, so nobody waits for a
 * lock and nobody's words are lost, also not those typed while offline. The
 * database has each update before anyone else hears of it.
 */
export function createPages({
  db,
  lookup,
  versions,
  tree,
  search,
  links,
  brain,
  presence,
  announce,
  now,
}) {
  const open = new Map();

  const load = async (fileId) => {
    const doc = new Y.Doc();
    // The changes first. What another server folds into the page between the two is
    // then read twice, and in the other order it would be missing.
    const changes = await db.queryAll(
      "SELECT * FROM hq_page_updates WHERE file_id = ? ORDER BY seq ASC",
      [fileId],
    );
    const saved = await db.queryOne(
      "SELECT * FROM hq_page_docs WHERE file_id = ?",
      [fileId],
    );
    if (!saved) throw new FileError("This page could not be read", 404);
    Y.applyUpdate(doc, fromBase64(saved.state));
    const later = changes.filter((u) => u.seq > saved.seq);
    for (const u of later) Y.applyUpdate(doc, fromBase64(u.data));
    const clients = await db.queryAll(
      "SELECT client_id, user_id FROM hq_page_clients WHERE file_id = ?",
      [fileId],
    );
    const page = {
      doc,
      people: new Map(clients.map((c) => [c.client_id, c.user_id])),
      seq: later.at(-1)?.seq ?? saved.seq,
      // Changes that are not in the history yet, by whom.
      authors: new Set(later.map((u) => u.user_id)),
      // Whether the history, search or the brain still have to follow.
      isWaiting: changes.length > 0,
      since: null,
      timer: null,
      usedAt: Date.now(),
    };
    if (page.isWaiting) schedule(fileId, page);
    return page;
  };

  /** The number of the newest change that is stored, or null when the page was deleted
      forever. In a transaction (`on`) nobody else can store one before it ends. */
  const newestSeq = async (fileId, on = db) => {
    const saved = await on.queryOne(
      `SELECT seq FROM hq_page_docs WHERE file_id = ?${on.rowLock ?? ""}`,
      [fileId],
    );
    if (!saved) return null;
    const last = await on.queryOne(
      "SELECT MAX(seq) AS seq FROM hq_page_updates WHERE file_id = ?",
      [fileId],
    );
    return Math.max(saved.seq, last?.seq ?? 0);
  };

  /* One thing at a time for each page, so that two never load it twice or give two
     changes the same number.

     While a new version of HQ takes over, two servers run for some minutes. So a page in
     memory counts only as long as nobody stored more of it. The old server used to write
     what it remembered over what the new one had stored since. */
  const queues = new Map();
  const within = (fileId, work) => {
    const run = (queues.get(fileId) ?? Promise.resolve()).then(async () => {
      let page = open.get(fileId);
      if (page && (await newestSeq(fileId)) !== page.seq) {
        clearTimeout(page.timer);
        open.delete(fileId);
        page = null;
      }
      if (!page) {
        page = await load(fileId);
        open.set(fileId, page);
      }
      page.usedAt = Date.now();
      try {
        return await work(page);
      } catch (err) {
        // What is in memory may be ahead of the database now.
        clearTimeout(page.timer);
        open.delete(fileId);
        throw err;
      }
    });
    const settled = run.catch(() => {});
    queues.set(fileId, settled);
    void settled.then(() => {
      if (queues.get(fileId) === settled) queues.delete(fileId);
    });
    return run;
  };

  /** For what nobody is waiting for. The page can be gone by then. */
  const finish = (fileId) =>
    within(fileId, () => checkpoint(fileId)).catch((err) => {
      if (err.statusCode !== 404)
        console.error("[files] history of", fileId, err.message);
    });

  const schedule = (fileId, page) => {
    page.since ??= Date.now();
    clearTimeout(page.timer);
    const wait = Math.min(PAUSE_MS, page.since + LONGEST_MS - Date.now());
    page.timer = setTimeout(() => finish(fileId), Math.max(0, wait));
    page.timer.unref?.();
  };

  /** Puts what the page holds now in its history. */
  const record = async (fileId, page, content, entry) => {
    const json = JSON.stringify(content);
    const authors = [...page.authors];
    await db.transaction(async (tx) => {
      const file = await tx.queryOne(
        `SELECT * FROM hq_files WHERE id = ?${tx.rowLock ?? ""}`,
        [fileId],
      );
      // Deleted forever meanwhile.
      if (!file) return;
      if ((await newestSeq(fileId, tx)) !== page.seq) throw elsewhere();
      await versions.record(tx, file, {
        kind: "edit",
        doc: json,
        blame: JSON.stringify(
          blameOf(page.doc.getXmlFragment(FRAGMENT), page.people),
        ),
        size: json.length,
        ...entry,
        authors: entry.authors ?? authors,
      });
      await tx.exec(
        "UPDATE hq_page_docs SET state = ?, seq = ? WHERE file_id = ?",
        [toBase64(Y.encodeStateAsUpdate(page.doc)), page.seq, fileId],
      );
      if (file.brain_path) await brain.expect(tx, fileId, page.seq);
    });
    page.authors.clear();
  };

  /**
   * Puts what the page holds now in its history, search and the brain.
   *
   * The changes it is made of are deleted last, and `recover` looks for them. They used
   * to go with the entry in the history. When the server died right after that, search
   * and the links to other pages stayed as they were until someone wrote in the page
   * again.
   */
  const checkpoint = async (fileId, entry = {}) => {
    const page = open.get(fileId);
    clearTimeout(page.timer);
    page.since = null;
    if (!page.isWaiting && !entry.kind) return;
    const content = contentOf(page.doc);
    if (page.authors.size > 0 || entry.kind)
      await record(fileId, page, content, entry);
    await search.index(fileId, pageToText(content));
    await links.record(fileId, content, {
      fragment: page.doc.getXmlFragment(FRAGMENT),
      people: page.people,
    });
    await db.exec(
      "DELETE FROM hq_page_updates WHERE file_id = ? AND seq <= ?",
      [fileId, page.seq],
    );
    page.isWaiting = false;
    await brain.changed(fileId);
    await announce(fileId);
  };

  /** Remembers who is behind each client the first time it writes something. */
  const introduce = async (tx, fileId, clients, userId) => {
    for (const client of clients)
      await tx.exec(
        "INSERT INTO hq_page_clients (file_id, client_id, user_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        [fileId, client, userId],
      );
  };

  const versionOf = async (fileId) =>
    (
      await db.queryOne("SELECT version_id FROM hq_files WHERE id = ?", [
        fileId,
      ])
    )?.version_id;

  const keep = async (fileId, page, userId, update, clientId, writer) => {
    const seq = page.seq + 1;
    const by = writer ?? userId;
    const strangers = clientsIn(update).filter((c) => !page.people.has(c));
    // Together, or a letter could be there without anyone knowing who wrote it.
    await db.transaction(async (tx) => {
      if ((await newestSeq(fileId, tx)) !== page.seq) throw elsewhere();
      await tx.exec(
        "INSERT INTO hq_page_updates (file_id, seq, data, user_id, created_at) VALUES (?, ?, ?, ?, ?)",
        [fileId, seq, toBase64(update), userId, now()],
      );
      await introduce(tx, fileId, strangers, by);
    });
    page.seq = seq;
    page.authors.add(userId);
    page.isWaiting = true;
    for (const client of strangers) page.people.set(client, by);
    presence.tell(fileId, "file_update", {
      seq,
      update: toBase64(update),
      clientId,
    });
  };

  /** A page that a mod or a script made up. */
  const readDoc = (doc) => {
    try {
      return readPage(doc);
    } catch (err) {
      throw new FileError(`HQ cannot read that page: ${err.message}`);
    }
  };

  const pages = {
    /** @param input as for any file, with `markdown` or `doc` to start from */
    async create(userId, { markdown, doc, ...input }) {
      const content = doc
        ? readDoc(doc)
        : markdown
          ? await readMarkdown(markdown)
          : emptyPage();
      const ydoc = new Y.Doc();
      prosemirrorToYXmlFragment(
        pageSchema.nodeFromJSON(content),
        ydoc.getXmlFragment(FRAGMENT),
      );
      checkAdded(ydoc);
      const state = Y.encodeStateAsUpdate(ydoc);
      const json = JSON.stringify(content);
      const id = await tree.create(
        userId,
        { ...input, kind: "page" },
        async (tx, fileId) => {
          await tx.exec(
            "INSERT INTO hq_page_docs (file_id, state, seq) VALUES (?, ?, 0)",
            [fileId, toBase64(state)],
          );
          await introduce(tx, fileId, clientsIn(state), userId);
          await versions.record(
            tx,
            await tx.queryOne("SELECT * FROM hq_files WHERE id = ?", [fileId]),
            {
              kind: "create",
              authors: [userId],
              doc: json,
              blame: JSON.stringify(
                blameOf(
                  ydoc.getXmlFragment(FRAGMENT),
                  new Map([[String(ydoc.clientID), userId]]),
                ),
              ),
              size: json.length,
            },
          );
        },
      );
      await search.index(id, pageToText(content));
      await links.record(id, content);
      return id;
    },

    /**
     * Gives a browser what it misses, and takes what it has that HQ does not. From
     * someone who may only comment it takes suggestions, and refuses anything else.
     *
     * @param known the browser's Yjs state vector. Everything comes back without it.
     * @param update what it changed
     * @param format what the browser's editor knows, see PAGE_FORMAT
     */
    async sync(userId, fileId, { clientId, known, update, format }) {
      if (format !== undefined && format < PAGE_FORMAT)
        throw new FileError("HQ was updated. Reload it to go on", 426);
      const { file, role } = await lookup.open(
        userId,
        fileId,
        update ? "commenter" : "viewer",
      );
      return within(file.id, async (page) => {
        if (clientId && known !== undefined)
          presence.expect(userId, file.id, String(clientId).slice(0, 80));
        let missing;
        try {
          if (update) {
            const bytes = fromBase64(update);
            const before = stateOf(page.doc);
            // A repeat, after an answer that got lost, changes nothing.
            const added = changesBy(page.doc, () => {
              if (atLeast(role, "editor")) Y.applyUpdate(page.doc, bytes);
              else applySuggestion(page.doc, bytes, userId);
            });
            if (added) {
              checkAdded(page.doc, before);
              await keep(file.id, page, userId, added, clientId ?? null);
              schedule(file.id, page);
            }
          }
          missing =
            known === undefined && update
              ? null
              : Y.encodeStateAsUpdate(
                  page.doc,
                  known ? fromBase64(known) : undefined,
                );
        } catch (err) {
          if (err.code || err.statusCode) throw err;
          throw new FileError("HQ could not read that change");
        }
        return {
          seq: page.seq,
          known: toBase64(Y.encodeStateVector(page.doc)),
          update: missing && toBase64(missing),
        };
      });
    },

    /** The page as the editor's own structure. */
    json: (fileId) => within(fileId, async (page) => contentOf(page.doc)),
    markdown: async (fileId) => pageToMarkdown(await pages.json(fileId)),

    /**
     * Makes the page say something else, as one step in its history. Only the words
     * that differ change, so people typing in it keep their place and their text.
     *
     * @param change the new content, or a function from the current content to it
     * @param entry how it is in the history. An agent's text says nothing of colours and
     *   the like, so those stay. Anything else is taken over exactly.
     * @param suggest `{ id, user }` to propose the change for someone to accept
     * @returns the history entries before and after it, or null when it already said
     *   that
     */
    async replace(
      userId,
      fileId,
      change,
      entry = { kind: "agent" },
      { suggest = null } = {},
    ) {
      return within(fileId, async (page) => {
        // What people wrote until now stays an entry of its own.
        await checkpoint(fileId);
        const wanted =
          typeof change === "function" ? change(contentOf(page.doc)) : change;
        const content = readPage(wanted);
        // A client of its own for every change, as the author differs each time.
        page.doc.clientID = crypto.getRandomValues(new Uint32Array(1))[0];
        const update = changesBy(page.doc, () =>
          mergeInto(page.doc, content, {
            exact: entry.kind !== "agent",
            suggest,
          }),
        );
        if (!update) return null;
        const old = await versionOf(fileId);
        const writer = entry.kind === "agent" ? AGENT + userId : userId;
        await keep(fileId, page, userId, update, null, writer);
        await checkpoint(fileId, { ...entry, authors: [userId] });
        return { before: old, after: await versionOf(fileId) };
      });
    },

    /** Finishes what a server that died, or that ran beside this one, left waiting. */
    async recover() {
      const rows = await db.queryAll(
        "SELECT DISTINCT file_id FROM hq_page_updates",
      );
      for (const r of rows) await finish(r.file_id);
    },

    /** Finishes what is waiting, before the server stops. */
    async flush() {
      for (const [fileId, page] of open)
        if (page.isWaiting) await finish(fileId);
    },

    /** Lets go of pages nobody is using. */
    sweep() {
      for (const [fileId, page] of open)
        if (
          !page.isWaiting &&
          !queues.has(fileId) &&
          Date.now() - page.usedAt > IDLE_MS
        )
          open.delete(fileId);
    },
  };
  return pages;
}
