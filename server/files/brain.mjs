import crypto from "node:crypto";
import { COLLECTIONS, loadCollection } from "../workspace/collections.mjs";
import { atLeast } from "./access.mjs";
import { markdownOf, markOf } from "./brainDoc.mjs";
import { FileError } from "./errors.mjs";
import { readMarkdown } from "./reading/markdown.mjs";

/* Saving to git blocks the server for a moment, so it waits for a longer pause
   than the history does. */
const PAUSE_MS = 30_000;
/** Who owns documents that came from the brain. Only admins can share them. */
export const HQ_ITSELF = "hq";

const idOf = (repoId, path) =>
  `file-brain-${crypto.createHash("sha256").update(`${repoId}\n${path}`).digest("hex").slice(0, 24)}`;

/**
 * Keeps company brain documents and files the same thing.
 *
 * Agents remember by writing Markdown to the brain's git repositories. Those are
 * pages here, so people can edit them like any other page, and what people write
 * goes back to git for the agents. They used to be two copies that only met when
 * someone saved a whole document.
 *
 * Agents and every browser read the brain as a whole, without asking who may open a
 * page. So a page is only in it while everyone who can read that brain can also
 * open the page. Made private, or moved somewhere private, it leaves the brain, and
 * it is back once it is open again. Git keeps what it said before.
 *
 * @param commit writes a document to git
 * @param remove deletes one from git
 */
export function createBrain({ db, lookup, commit, remove, late }) {
  const waiting = new Map();
  /** The last thing each page does with git, so that a page made private while it is
      being saved is taken out after that and not before. */
  const busy = new Map();
  const inOrder = (fileId, work) => {
    const next = (busy.get(fileId) ?? Promise.resolve())
      .catch(() => {})
      .then(work)
      .finally(() => {
        if (busy.get(fileId) === next) busy.delete(fileId);
      });
    busy.set(fileId, next);
    return next;
  };

  const forget = (fileId) => {
    clearTimeout(waiting.get(fileId));
    waiting.delete(fileId);
  };

  /** Remembers what a document said when it and its page were the same. */
  const seen = (doc) =>
    db.exec(
      "UPDATE hq_files SET brain_seen = ? WHERE brain_repo_id = ? AND brain_path = ?",
      [markOf(doc), doc.repo_id, doc.path],
    );

  /** The brain has what the page says, or is not meant to. */
  const settled = async (fileId) => {
    forget(fileId);
    await db.exec("DELETE FROM hq_brain_waiting WHERE file_id = ?", [fileId]);
  };

  const repos = async () =>
    (await loadCollection(db, COLLECTIONS.connectedRepos)).filter(
      (r) => r.isBrain,
    );

  const fileAt = (repoId, path) =>
    db.queryOne(
      "SELECT * FROM hq_files WHERE brain_repo_id = ? AND brain_path = ?",
      [repoId, path],
    );

  /** Whether everyone who can read a brain can open a file. */
  const reaches = ({ everyone, people }, repo) =>
    Boolean(everyone) ||
    (repo.private && repo.memberIds.every((id) => people.has(id)));
  const isOpen = async (file, repo) => {
    const parents = await lookup.withParents(file.id);
    if (parents.some((f) => f.trashed_at)) return false;
    const access = await lookup.accessTo(parents);
    return reaches(access.audience(file.id), repo);
  };

  /** Adds a row once, also when two requests get here together. */
  const place = async (repoId, path, title, parentId) => {
    const id = idOf(repoId, path);
    const at = new Date().toISOString();
    await db.exec(
      `INSERT INTO hq_files (id, kind, title, icon, parent_id, owner_id, brain_repo_id, brain_path, created_by, created_at, updated_by, updated_at)
       VALUES (?, 'folder', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [
        id,
        title,
        path === "/" ? "🧠" : null,
        parentId,
        HQ_ITSELF,
        repoId,
        path,
        HQ_ITSELF,
        at,
        HQ_ITSELF,
        at,
      ],
    );
    return fileAt(repoId, path);
  };

  /** The folder of a document, made with those around it when they are not there.
      Null when someone made it private: what is new in the brain is for everyone who
      can read it, so it goes to the top. */
  const folderFor = async (repo, path) => {
    const repoId = repo.id;
    const name = repo.name.split("/").pop() || "Company brain";
    let folder = await place(repoId, "/", name, null);
    const parts = path.split("/").slice(0, -1);
    for (const [i, name] of parts.entries())
      folder = await place(
        repoId,
        `${parts.slice(0, i + 1).join("/")}/`,
        name,
        folder.id,
      );
    return (await isOpen(folder, repo)) ? folder.id : null;
  };

  const add = async (repo, path, title, markdown, author) => {
    const parentId = await folderFor(repo, path);
    return late.pages.create(author, {
      title,
      markdown,
      parentId,
      uploaded: true,
      trusted: { ownerId: HQ_ITSELF, brain: { repoId: repo.id, path } },
    });
  };

  const takeOut = async (file) => {
    await settled(file.id);
    // First from what everyone's browser gets, whatever happens to git.
    await db.exec("DELETE FROM brain_docs WHERE path = ? AND repo_id = ?", [
      file.brain_path,
      file.brain_repo_id,
    ]);
    remove({ repoId: file.brain_repo_id, relPath: file.brain_path });
  };

  const write = async (fileId) => {
    const file = await db.queryOne("SELECT * FROM hq_files WHERE id = ?", [
      fileId,
    ]);
    if (!file?.brain_path || file.kind !== "page") return settled(fileId);
    const repo = (await repos()).find((r) => r.id === file.brain_repo_id);
    if (!repo) return;
    if (!(await isOpen(file, repo))) return takeOut(file);
    const owed = await db.queryOne(
      "SELECT seq FROM hq_brain_waiting WHERE file_id = ?",
      [fileId],
    );
    const content = await late.pages.markdown(fileId);
    const author = await db.queryOne("SELECT name FROM users WHERE id = ?", [
      file.updated_by,
    ]);
    const { commitHash } = commit({
      repoId: file.brain_repo_id,
      relPath: file.brain_path,
      title: file.title,
      content,
      author: author?.name ?? file.updated_by,
    });
    const folder = file.brain_path.split("/").slice(0, -1).join("/");
    await db.exec(
      `INSERT INTO brain_docs (path, repo_id, title, folder, updated_label, acl, restricted, summary, git_commit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET title = excluded.title, summary = excluded.summary,
         updated_label = excluded.updated_label, git_commit = excluded.git_commit,
         restricted = CASE WHEN excluded.restricted = 1 THEN 1 ELSE brain_docs.restricted END,
         decisions_json = '[]', actions_json = '[]'`,
      [
        file.brain_path,
        file.brain_repo_id,
        file.title,
        folder,
        file.updated_at.slice(0, 10),
        repo.private ? "Restricted members" : "All employees",
        repo.private ? 1 : 0,
        content,
        commitHash,
      ],
    );
    await seen({
      repo_id: file.brain_repo_id,
      path: file.brain_path,
      title: file.title,
      summary: content,
    });
    // Unless someone wrote in it meanwhile.
    if (owed)
      await db.exec(
        "DELETE FROM hq_brain_waiting WHERE file_id = ? AND seq = ?",
        [fileId, owed.seq],
      );
  };

  const save = (fileId) => inOrder(fileId, () => write(fileId));

  /** Makes a page of a document. One that cannot be a page, such as one that is too
      long, stays in the brain only. It used to keep everyone from opening Files. */
  const adoptOne = async (repo, doc) => {
    try {
      await add(repo, doc.path, doc.title, markdownOf(doc), HQ_ITSELF);
      await seen(doc);
    } catch (err) {
      // During a release two servers do this, and the other one was first.
      if (await fileAt(doc.repo_id, doc.path)) return;
      notPages.add(idOf(doc.repo_id, doc.path));
      console.error("[files] no page of", doc.repo_id, doc.path, err.message);
    }
  };

  let adopting = null;
  /** Documents that could not be made pages, so that not everyone who opens Files waits
      for another try. The next start tries again. */
  const notPages = new Set();
  const brain = {
    /** Makes pages of documents that have none yet: from before files existed, and
        from a brain that was just connected. */
    adopt() {
      adopting ??= (async () => {
        const docs = await db.queryAll(
          `SELECT d.* FROM brain_docs d
           LEFT JOIN hq_files f ON f.brain_repo_id = d.repo_id AND f.brain_path = d.path
           WHERE f.id IS NULL`,
        );
        if (docs.length === 0) return;
        const known = new Map((await repos()).map((r) => [r.id, r]));
        for (const doc of docs) {
          const repo = known.get(doc.repo_id);
          if (repo && !notPages.has(idOf(doc.repo_id, doc.path)))
            await adoptOne(repo, doc);
        }
      })().finally(() => {
        adopting = null;
      });
      return adopting;
    },

    /**
     * Takes over what someone wrote in a document without Files.
     *
     * That is done by the version of HQ from before Files, which runs beside this one
     * for some minutes during a release, and again if the company has to go back. Its
     * words were in no page, and were gone when someone changed the page. The page keeps
     * what it said until now in its history.
     */
    async takeOver() {
      const docs = await db.queryAll(
        `SELECT d.*, f.id AS file_id, f.brain_seen FROM brain_docs d
         JOIN hq_files f ON f.brain_repo_id = d.repo_id AND f.brain_path = d.path
         WHERE f.kind = 'page' AND f.brain_seen IS NOT NULL`,
      );
      for (const doc of docs) {
        if (markOf(doc) === doc.brain_seen) continue;
        const content = markdownOf(doc);
        try {
          await brain.written({
            repoId: doc.repo_id,
            relPath: doc.path,
            title: doc.title,
            content,
            author: HQ_ITSELF,
          });
          await seen(doc);
        } catch (err) {
          console.error("[files] brain", doc.path, err.message);
        }
      }
    },

    /** Throws when someone may look at the page of a document but not change it. Of a
        page they cannot see they are not told, and `written` leaves that one alone. */
    async mayWrite(userId, repoId, relPath) {
      const file = await fileAt(repoId, relPath);
      if (!file) return;
      const access = await lookup.accessTo(await lookup.withParents(file.id));
      const role = access.roleOf(userId, file.id);
      if (role && !atLeast(role, "editor"))
        throw new FileError(
          "You can look at that document but not change it",
          403,
        );
    },

    /** An agent, or a screen outside Files, wrote a document. Returns the id of its
        page, or nothing for a brain that is not connected. */
    async written({ repoId, relPath, title, content, author }) {
      await brain.adopt();
      const repo = (await repos()).find((r) => r.id === repoId);
      if (!repo) return;
      const file = await fileAt(repoId, relPath);
      if (file && (await isOpen(file, repo))) {
        await late.pages.replace(author, file.id, await readMarkdown(content));
        // It came from git just now.
        await settled(file.id);
        if (title && title !== file.title)
          await db.exec("UPDATE hq_files SET title = ? WHERE id = ?", [
            title,
            file.id,
          ]);
        return file.id;
      }
      // The page there is private or in the trash. Whoever writes this does not know
      // about it, so it stays as it is, and these words get a page of their own.
      if (file)
        await db.exec(
          "UPDATE hq_files SET brain_repo_id = NULL, brain_path = NULL WHERE id = ?",
          [file.id],
        );
      return add(repo, relPath, title, content, author);
    },

    /**
     * Writes down, together with a change of a page, that the brain has to get it.
     * Only a timer used to know. When the server died, or git failed, agents went on
     * reading the old words until someone changed the page again.
     *
     * @param seq the number of the newest change in the page
     */
    expect: (tx, fileId, seq) =>
      tx.exec(
        `INSERT INTO hq_brain_waiting (file_id, seq) VALUES (?, ?)
         ON CONFLICT(file_id) DO UPDATE SET seq = excluded.seq`,
        [fileId, seq],
      ),

    /** Someone changed a page here. Does nothing for one that is not in the brain. */
    async changed(fileId) {
      const owed = await db.queryOne(
        "SELECT seq FROM hq_brain_waiting WHERE file_id = ?",
        [fileId],
      );
      if (!owed) return;
      forget(fileId);
      const timer = setTimeout(() => {
        waiting.delete(fileId);
        void save(fileId).catch((err) =>
          console.error("[files] brain", err.message),
        );
      }, PAUSE_MS);
      timer.unref?.();
      waiting.set(fileId, timer);
    },
    renamed: (fileId) => save(fileId),

    /** Agents stop finding it. Git still has every earlier version. */
    async removed(files) {
      for (const f of files)
        if (f.kind === "page" && f.brain_path)
          await inOrder(f.id, () => takeOut(f));
    },

    /**
     * Puts pages in the brain or takes them out, after a change in who can open them.
     * Does nothing for a page that is where it belongs.
     *
     * @param some rows of hq_files. Without it every page, for what changed outside
     *   Files, such as who can read a brain.
     */
    async settle(some = null) {
      const brains = new Map((await repos()).map((r) => [r.id, r]));
      if (brains.size === 0 || some?.every((f) => !f.brain_path)) return;
      const { files, access, inTrash } = await lookup.all();
      const wanted = some && new Set(some.map((f) => f.id));
      const docs = await db.queryAll("SELECT repo_id, path FROM brain_docs");
      const there = new Set(docs.map((d) => `${d.repo_id}\n${d.path}`));
      for (const f of files) {
        const repo = brains.get(f.brain_repo_id);
        if (f.kind !== "page" || !repo || (wanted && !wanted.has(f.id)))
          continue;
        const belongs = !inTrash(f) && reaches(access.audience(f.id), repo);
        if (belongs === there.has(`${f.brain_repo_id}\n${f.brain_path}`))
          continue;
        if (belongs) await save(f.id);
        else await inOrder(f.id, () => takeOut(f));
      }
    },

    /** Saves the pages that were left waiting: the server died, or git failed. */
    async recover() {
      const rows = await db.queryAll("SELECT file_id FROM hq_brain_waiting");
      for (const { file_id: fileId } of rows)
        if (!waiting.has(fileId))
          await save(fileId).catch((err) =>
            console.error("[files] brain", err.message),
          );
    },

    async flush() {
      for (const [fileId, timer] of waiting) {
        clearTimeout(timer);
        await save(fileId).catch((err) =>
          console.error("[files] brain", err.message),
        );
      }
      waiting.clear();
    },
  };
  return brain;
}
