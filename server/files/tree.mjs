import crypto from "node:crypto";
import {
  atLeast,
  audienceDiffers,
  GIVEN_ROLES,
  makesOwner,
  onlyFor,
  ownSetting,
} from "./access.mjs";
import { wordsIn } from "./bodies.mjs";
import { FileError } from "./errors.mjs";
import { logEvents } from "./events.mjs";
import { NEW_KINDS } from "./kinds.mjs";
import { forgetPlaces } from "../stuff/forget.mjs";

const MAX_TITLE = 300;
const MAX_PROPS = 200_000;
/** Held by a change that moves files. Any number does that nothing else in HQ holds. */
const MOVE_LOCK = 4153;

/** Tables with rows for a file, emptied when it is deleted forever. */
const OF_FILE = [
  "hq_file_members",
  "hq_file_versions",
  "hq_file_events",
  "hq_file_marks",
  "hq_file_comments",
  "hq_file_text",
  "hq_file_chats",
  "hq_page_docs",
  "hq_page_updates",
  "hq_page_clients",
  "hq_page_links",
  "hq_brain_waiting",
  "hq_file_notices",
];

const inItself = () => new FileError("A folder cannot go inside itself");

const cleanTitle = (title) =>
  String(title ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE);

const propsJson = (props) => {
  if (props == null) return null;
  const json = JSON.stringify(props);
  if (typeof props !== "object" || json.length > MAX_PROPS)
    throw new FileError("That is too much to keep on one file");
  return json;
};

/** What a file keeps in its `props` that only HQ changes: what a row says in its columns
    and the columns and views of a database, which server/files/database checks, and
    whether it is a template, see templates/marker.mjs. */
const KEPT = {
  page: ["values", "number", "template"],
  database: ["columns", "views", "removed", "next", "template"],
};

/** Someone's props with those as they are now. Without this, choosing small text on a
    row's page could put back a cell that someone else changed in the meantime. */
function withKept(file, props) {
  const now = file.props_json ? JSON.parse(file.props_json) : {};
  const next = { ...props };
  for (const key of KEPT[file.kind] ?? []) {
    delete next[key];
    if (key in now) next[key] = now[key];
  }
  return propsJson(next);
}

/** Files as a tree: where they are, what they are called and who they are for.
    What is in them is kept by versions.mjs and pages.mjs. */
export function createTree({
  db,
  lookup,
  announce,
  versions,
  previews,
  brain,
  live,
  notices,
  steps,
  now,
}) {
  const log = (tx, userId, fileId, kind, detail) =>
    logEvents(tx, userId, now(), [{ fileId, kind, detail }]);

  const describe = (file, access, userId, mark, trashed, preview) => {
    const { everyone } = access.audience(file.id);
    const role = access.roleOf(userId, file.id);
    return {
      id: file.id,
      kind: file.kind,
      title: file.title,
      ext: file.ext,
      mime: file.mime,
      icon: file.icon,
      cover: file.cover,
      // A folder they may not see is not named. The file shows at the top, and only
      // `isInFolder` says that something else decides who it is for.
      parentId:
        file.parent_id && access.canSee(file.parent_id)(userId)
          ? file.parent_id
          : null,
      position: file.position,
      ownerId: file.owner_id,
      access: file.access,
      everyone,
      publicLinkMode: file.public_link_mode ?? null,
      publicLinkToken: file.public_link_mode
        ? (file.public_link_token ?? null)
        : null,
      isInFolder: Boolean(file.parent_id),
      role,
      onlyAsAdmin: access.onlyAsAdmin(userId, file.id),
      starredAt: mark?.starred_at ?? null,
      openedAt: mark?.opened_at ?? null,
      props: file.props_json ? JSON.parse(file.props_json) : null,
      versionId: file.version_id,
      rev: file.rev,
      size: file.size_bytes,
      // A small picture of it, which `previews` has. Another one when it looks different.
      preview,
      brain: file.brain_path
        ? { repoId: file.brain_repo_id, path: file.brain_path }
        : null,
      createdBy: file.created_by,
      createdAt: file.created_at,
      updatedBy: file.updated_by,
      updatedAt: file.updated_at,
      trashed,
      trashedAt: file.trashed_at,
      trashedBy: file.trashed_by,
    };
  };

  /** Gives a file a setting of its own, so that it stays for the people it is for now,
      wherever it goes. */
  const keepAudience = async (tx, file, audience) => {
    const { access, everyone, people } = ownSetting(audience, file.owner_id);
    await tx.exec(
      "UPDATE hq_files SET access = ?, everyone_role = ? WHERE id = ?",
      [access, everyone, file.id],
    );
    for (const [personId, role] of people)
      await giveRole(tx, file.id, personId, role);
  };
  const giveRole = (tx, fileId, personId, role) =>
    tx.exec(
      `INSERT INTO hq_file_members (file_id, user_id, role) VALUES (?, ?, ?)
       ON CONFLICT(file_id, user_id) DO UPDATE SET role = excluded.role`,
      [fileId, personId, role],
    );

  /** Within a move to a folder: waits for the one before it, and asks once more whether
      the file would be in itself. Two people who moved two folders into each other at the
      same moment were both told that it was done, and then neither folder was anywhere. */
  const moveAlone = async (tx, id, parentId) => {
    if (tx.rowLock) await tx.exec(`SELECT pg_advisory_xact_lock(${MOVE_LOCK})`);
    const parents = await lookup.withParents(parentId, tx);
    if (parents.some((p) => p.id === id)) throw inItself();
  };

  const nextPosition = async (tx, parentId) => {
    const row = await tx.queryOne(
      `SELECT MAX(position) AS top FROM hq_files WHERE ${parentId ? "parent_id = ?" : "parent_id IS NULL"}`,
      parentId ? [parentId] : [],
    );
    return Number(row?.top ?? 0) + 1;
  };

  const marksOf = async (userId) =>
    new Map(
      (
        await db.queryAll("SELECT * FROM hq_file_marks WHERE user_id = ?", [
          userId,
        ])
      ).map((m) => [m.file_id, m]),
    );

  const mark = (userId, fileId, column, value) =>
    db.exec(
      `INSERT INTO hq_file_marks (file_id, user_id, ${column}) VALUES (?, ?, ?)
       ON CONFLICT(file_id, user_id) DO UPDATE SET ${column} = excluded.${column}`,
      [fileId, userId, value],
    );

  const tree = {
    /** Everything this person may see, in the trash or not. */
    async list(userId) {
      await brain.adopt();
      const { files, access, inTrash } = await lookup.all();
      const marks = await marksOf(userId);
      const pictures = await previews.all();
      return files
        .filter((f) => access.canSee(f.id)(userId))
        .map((f) =>
          describe(
            f,
            access,
            userId,
            marks.get(f.id),
            inTrash(f),
            pictures.get(f.id) ?? null,
          ),
        );
    },

    async get(userId, id) {
      const { file, access, trashed } = await lookup.open(userId, id);
      const m = await db.queryOne(
        "SELECT * FROM hq_file_marks WHERE file_id = ? AND user_id = ?",
        [file.id, userId],
      );
      const preview = await previews.ofFile(file);
      return describe(file, access, userId, m, trashed, preview);
    },

    /** Who can use a file, for the sharing screen. */
    async people(userId, id) {
      const { file, access } = await lookup.open(userId, id);
      const { everyone, people } = access.audience(file.id);
      return {
        access: file.access,
        everyone,
        people: [...people].map(([personId, role]) => ({ personId, role })),
      };
    },

    /** Adds the row. What goes in it is up to the caller, within `fill`. */
    async create(userId, input, fill = async () => {}) {
      const kind = String(input.kind ?? "page");
      if (!input.uploaded && !Object.hasOwn(NEW_KINDS, kind))
        throw new FileError("HQ cannot make that kind of file");
      const parentId = input.parentId || null;
      // Both set by HQ itself, never by a browser: for documents from the brain, and an
      // id for what may be asked for twice. The same for the `step` of a database that
      // it is one of the new rows of.
      const { trusted, newId } = input;
      if (parentId && !trusted) await lookup.open(userId, parentId, "editor");
      if (input.access != null && !["public", "private"].includes(input.access))
        throw new FileError("A file is public or private");
      const id = newId ?? `file-${crypto.randomUUID()}`;
      const at = now();
      await db.transaction(async (tx) => {
        const step = await steps.begin(tx, userId, [parentId], {
          number: input.step,
        });
        await tx.exec(
          `INSERT INTO hq_files (id, kind, title, ext, mime, icon, cover, parent_id, position, owner_id, access, props_json, brain_repo_id, brain_path, created_by, created_at, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            kind,
            cleanTitle(input.title),
            input.ext ?? NEW_KINDS[kind] ?? "",
            input.mime ?? "",
            wordsIn(input.icon),
            wordsIn(input.cover),
            parentId,
            Number.isFinite(input.position)
              ? input.position
              : await nextPosition(tx, parentId),
            trusted?.ownerId ?? userId,
            input.access ?? null,
            propsJson(input.props),
            trusted?.brain.repoId ?? null,
            trusted?.brain.path ?? null,
            userId,
            at,
            userId,
            at,
          ],
        );
        if (kind === "page") step.replaced(parentId, id, { in: false });
        step.happened(
          id,
          input.uploaded ? "uploaded" : "created",
          {},
          parentId,
        );
        await fill(tx, id);
        await step.end();
      });
      await announce(id, { within: [parentId] });
      return id;
    },

    /** Renames, moves and dresses up a file. */
    async update(userId, id, change) {
      const { file, access } = await lookup.open(userId, id, "editor");
      const set = {};
      if ("title" in change) set.title = cleanTitle(change.title);
      const renames = "title" in set && set.title !== file.title;
      for (const field of ["icon", "cover"])
        if (field in change) set[field] = wordsIn(change[field]);
      if (Number.isFinite(change.position)) set.position = change.position;
      const moves =
        "parentId" in change &&
        (change.parentId || null) !== (file.parent_id || null);
      const before = access.firstSeen([file.id]);
      let staysAsItIs = false;
      if (moves) {
        const place = await tree.checkMove(userId, file, access, change);
        set.parent_id = place.parentId;
        staysAsItIs = place.staysAsItIs;
        set.position ??= await nextPosition(db, set.parent_id);
      }
      const dressed = "props" in change;
      if (Object.keys(set).length === 0 && !dressed) return;
      await db.transaction(async (tx) => {
        if (set.parent_id) await moveAlone(tx, file.id, set.parent_id);
        const step = await steps.begin(tx, userId, [
          file.parent_id,
          set.parent_id,
        ]);
        const current = await step.file(file.id);
        if (dressed) set.props_json = withKept(current, change.props);
        step.changed(current, set);
        const columns = Object.keys(set);
        await tx.exec(
          `UPDATE hq_files SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
          [...Object.values(set), file.id],
        );
        if (staysAsItIs) await keepAudience(tx, file, access.audience(file.id));
        const { title: name, parent_id: place } = current;
        const isIn = moves ? set.parent_id : place;
        if (renames)
          step.happened(
            file.id,
            "renamed",
            { from: name, to: set.title },
            isIn,
          );
        if (moves)
          step.happened(file.id, "moved", { from: place, to: isIn }, isIn);
        await step.end();
      });
      await announce(file.id, {
        tree: moves,
        before,
        within:
          renames || moves
            ? [file.parent_id, moves ? set.parent_id : null]
            : [],
      });
      if (moves) await brain.settle(await lookup.withContents(file.id));
      if ((renames || moves) && file.brain_path) await brain.renamed(file.id);
    },

    /**
     * Where a file goes, when this person may put it there.
     *
     * The owner of a folder owns what is in it. That holds for what its owner puts
     * there, but not for a file that someone else tidies up: anybody used to be able
     * to own any public file, and close it or delete it forever, by moving it into a
     * folder of their own. Such a file `staysAsItIs`, with a setting of its own.
     */
    async checkMove(userId, file, access, { parentId }) {
      const target = parentId
        ? await lookup.open(userId, parentId, "editor")
        : null;
      if (target?.parents.some((p) => p.id === file.id)) throw inItself();
      const moved = { ...file, parent_id: parentId || null };
      const after = await lookup.accessTo([moved, ...(target?.parents ?? [])]);
      if (atLeast(access.roleOf(userId, file.id), "owner"))
        return { parentId: moved.parent_id, staysAsItIs: false };
      const here = access.audience(file.id);
      const there = after.audience(file.id);
      // Anyone may tidy up public files, but not hide or show one by moving it.
      if (audienceDiffers(here, there))
        throw new FileError(
          "Moving it there changes who can open it. Ask its owner or an admin",
          403,
        );
      return {
        parentId: moved.parent_id,
        staysAsItIs: makesOwner(here, there),
      };
    },

    /**
     * Decides who a file is for. `people` holds only the ones to change, null to
     * take someone off, so two people sharing at once both succeed.
     */
    async share(
      userId,
      id,
      {
        access: setting,
        everyone,
        people = {},
        ownerId,
        publicLinkMode,
        rotatePublicLink,
      },
    ) {
      const { file, access } = await lookup.open(userId, id, "owner");
      const before = access.firstSeen([file.id]);
      if (
        setting !== undefined &&
        ![null, "public", "private"].includes(setting)
      )
        throw new FileError("A file is public or private");
      if (
        publicLinkMode !== undefined &&
        ![null, "google", "public"].includes(publicLinkMode)
      )
        throw new FileError("Unknown external link setting");
      if (everyone !== undefined && !GIVEN_ROLES.includes(everyone))
        throw new FileError("HQ does not know that role");
      for (const role of Object.values(people))
        if (role !== null && !GIVEN_ROLES.includes(role))
          throw new FileError("HQ does not know that role");
      const named = [...Object.keys(people), ...(ownerId ? [ownerId] : [])];
      for (const personId of named)
        if (
          !(await db.queryOne("SELECT id FROM users WHERE id = ?", [personId]))
        )
          throw new FileError("That person is not in HQ");
      await db.transaction(async (tx) => {
        if (setting !== undefined)
          await tx.exec("UPDATE hq_files SET access = ? WHERE id = ?", [
            setting,
            file.id,
          ]);
        if (everyone !== undefined)
          await tx.exec("UPDATE hq_files SET everyone_role = ? WHERE id = ?", [
            everyone,
            file.id,
          ]);
        if (publicLinkMode !== undefined || rotatePublicLink) {
          const nextMode =
            publicLinkMode !== undefined
              ? publicLinkMode
              : (file.public_link_mode ?? null);
          const nextToken =
            nextMode && (!file.public_link_token || rotatePublicLink)
              ? crypto.randomBytes(24).toString("base64url")
              : file.public_link_token;
          await tx.exec(
            "UPDATE hq_files SET public_link_mode = ?, public_link_token = ? WHERE id = ?",
            [nextMode, nextToken ?? null, file.id],
          );
        }
        for (const [personId, role] of Object.entries(people))
          if (role === null)
            await tx.exec(
              "DELETE FROM hq_file_members WHERE file_id = ? AND user_id = ?",
              [file.id, personId],
            );
          else await giveRole(tx, file.id, personId, role);
        if (ownerId && ownerId !== file.owner_id) {
          await tx.exec("UPDATE hq_files SET owner_id = ? WHERE id = ?", [
            ownerId,
            file.id,
          ]);
          // They gave it away and did not ask to be shut out. When they left HQ, an
          // admin did it for them.
          if ((await lookup.people(tx)).has(file.owner_id))
            await giveRole(tx, file.id, file.owner_id, "editor");
        }
        await log(tx, userId, file.id, "shared", {
          access: setting,
          everyone,
          people,
          ownerId,
        });
      });
      await announce(file.id, {
        tree: true,
        before,
        within: [file.parent_id],
      });
      const added = Object.keys(people).filter(
        (p) => people[p] && p !== ownerId && !before(p),
      );
      await notices.send(userId, file.id, added, "shared");
      if (ownerId && ownerId !== file.owner_id)
        await notices.send(userId, file.id, [ownerId], "shared", {
          owner: true,
        });
      await brain.settle(await lookup.withContents(file.id));
    },

    /** Asks whoever decides about it to let them in. Says nothing about whether there is
        such a file, because the person may only have a link to it. */
    async request(userId, id, message) {
      const [file, ...parents] = await lookup.withParents(id);
      if (!file) return;
      const access = await lookup.accessTo([file, ...parents]);
      if (access.canSee(file.id)(userId)) return;
      const asked = await db.queryOne(
        "SELECT id FROM hq_file_notices WHERE file_id = ? AND from_id = ? AND kind = 'request' AND read_at IS NULL",
        [file.id, userId],
      );
      if (asked) return;
      const asks = await lookup.decidersOf(file, access);
      await notices.send(userId, file.id, asks, "request", {
        message: String(message ?? "").slice(0, 1_000),
      });
    },

    async star(userId, id, on) {
      const { file } = await lookup.open(userId, id);
      await mark(userId, file.id, "starred_at", on ? now() : null);
    },

    /** Remembered for the list of recent files. */
    async opened(userId, id) {
      const { file } = await lookup.open(userId, id);
      await mark(userId, file.id, "opened_at", now());
    },

    /** Everything in it goes with it, and comes back with it. */
    async trash(userId, id) {
      const { file } = await lookup.open(userId, id, "editor");
      await db.transaction(async (tx) => {
        const step = await steps.begin(tx, userId, [file.parent_id]);
        const current = await step.file(file.id);
        await tx.exec(
          "UPDATE hq_files SET trashed_at = ?, trashed_by = ? WHERE id = ?",
          [step.at, userId, file.id],
        );
        step.changed(current, { trashed_at: step.at });
        step.happened(file.id, "trashed", {}, current.parent_id);
        await step.end();
      });
      await announce(file.id, { tree: true, within: [file.parent_id] });
      await brain.removed(await lookup.withContents(file.id));
    },

    async restore(userId, id) {
      const { file, parents } = await lookup.open(userId, id, "editor", {
        inTrash: true,
      });
      // Taken out by itself, while the folder it was in stays in the trash.
      const goesToTop = parents.slice(1).some((p) => p.trashed_at);
      const here = (await lookup.accessTo(parents)).audience(file.id);
      const top = await lookup.accessTo([{ ...file, parent_id: null }]);
      const parentId = goesToTop ? null : file.parent_id;
      await db.transaction(async (tx) => {
        const step = await steps.begin(tx, userId, [file.parent_id]);
        const current = await step.file(file.id);
        await tx.exec(
          "UPDATE hq_files SET trashed_at = NULL, trashed_by = NULL, parent_id = ? WHERE id = ?",
          [parentId, file.id],
        );
        step.changed(current, { trashed_at: null, parent_id: parentId });
        // At the top everyone may edit, and that folder may have been for fewer.
        if (goesToTop && audienceDiffers(top.audience(file.id), here))
          await keepAudience(tx, file, here);
        step.happened(file.id, "untrashed", {}, parentId);
        await step.end();
      });
      await announce(file.id, { tree: true, within: [file.parent_id] });
      await brain.settle(await lookup.withContents(file.id));
    },

    /**
     * What goes when a file is deleted, and what stays: files in it with a setting
     * of their own that this person has no say over. Those move to the top, where
     * their own setting still decides who sees them. `inside` says who that was.
     */
    async split(userId, file) {
      const contents = await lookup.withContents(file.id);
      const around = await lookup.withParents(file.id);
      const access = await lookup.accessTo([...contents, ...around.slice(1)]);
      const gone = [];
      const kept = [];
      const visit = (f) => {
        if (!atLeast(access.roleOf(userId, f.id), "owner")) return kept.push(f);
        gone.push(f);
        for (const child of contents)
          if (child.parent_id === f.id) visit(child);
      };
      visit(contents.find((f) => f.id === file.id));
      return { gone, kept, inside: access };
    },

    /** Cannot be undone, so only from the trash and only by its owner or an admin. */
    async remove(userId, id) {
      const { file, access, trashed } = await lookup.open(userId, id, "owner", {
        inTrash: true,
      });
      if (!trashed) throw new FileError("Move it to the trash first");
      const { gone, kept, inside } = await tree.split(userId, file);
      const ids = gone.map((f) => f.id);
      const before = inside.firstSeen([...ids, ...kept.map((f) => f.id)]);
      for (const goneId of ids) await live.replace(goneId);
      const list = ids.map(() => "?").join(",");
      const blobs = await db.transaction(async (tx) => {
        const rows = await tx.queryAll(
          `SELECT DISTINCT blob_id FROM hq_file_versions WHERE file_id IN (${list}) AND blob_id IS NOT NULL`,
          ids,
        );
        const around = file.parent_id && access.audience(file.parent_id);
        const people = around && onlyFor(access.audience(file.id), around);
        await steps.lose(tx, userId, file, ids, people);
        for (const table of OF_FILE)
          await tx.exec(`DELETE FROM ${table} WHERE file_id IN (${list})`, ids);
        await forgetPlaces(
          tx,
          ids.map((goneId) => `file:${goneId}`),
        );
        await tx.exec(`DELETE FROM hq_files WHERE id IN (${list})`, ids);
        for (const f of kept)
          await tx.exec("UPDATE hq_files SET parent_id = NULL WHERE id = ?", [
            f.id,
          ]);
        return rows.map((r) => r.blob_id);
      });
      await versions.dropBlobs(blobs);
      await announce(file.id, { tree: true, before });
      await brain.removed(gone);
    },
  };
  return tree;
}
