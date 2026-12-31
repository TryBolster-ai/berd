import crypto from "node:crypto";
import { NOT_THE_SIDEBAR } from "../workspace/rights.mjs";

/** An error whose message is for the person. */
export class StuffError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/* What a place can be of, as the first part of its id: "channel:bugs". What is private
   to some people is asked about by the name given here, see `seenBy`. The rest is there
   for the whole company.

   Whatever has a line of its own in the sidebar has to be here, see `useThings` in
   src/features/bolster-hq/stuff/useThings.tsx. Databases were not, so they could not be
   put in a folder: "That is no longer there". */
const KINDS = new Map([
  ["folder", null],
  ["section", null],
  ["channel", "channels"],
  ["file", "files"],
  ["list", "lists"],
  ["mod", "mods"],
  ["product", null],
  ["marketing", null],
  ["social", null],
  ["page", null],
  ["dashboard", null],
  ["database", "databases"],
  ["link", null],
]);
/** Pages of HQ itself: all products and all files. They were headings that things could be
    put in, and Channels was one too. Now everything is in one tree of folders, so what was
    in one is at the top. An app from before that still puts things in them. */
const SECTIONS = ["section:products", "section:channels", "section:files"];
const MAX_MOVES = 1_000;
const MAX_TITLE = 60;
/** What was in a folder that is deleted goes in its place, this far apart. */
const STEP = 0.001;

const kindOf = (id) => id.slice(0, id.indexOf(":"));
const refOf = (id) => id.slice(id.indexOf(":") + 1);
const isFolder = (id) => kindOf(id) === "folder";
const isSection = (id) => kindOf(id) === "section";
const isFile = (id) => kindOf(id) === "file";
const gone = () => new StuffError("That is no longer there", 404);
const noFolder = () => new StuffError("That folder is no longer there", 404);

const readId = (value) => {
  const id = String(value ?? "");
  if (id.length > 240 || !KINDS.has(kindOf(id)) || !refOf(id)) throw gone();
  if (kindOf(id) === "section" && !SECTIONS.includes(id)) throw gone();
  return id;
};
const readPosition = (value) => {
  const position = Number(value);
  if (value == null || !Number.isFinite(position))
    throw new StuffError("Where in the order?");
  return position;
};
const readTitle = (value) => {
  const title = String(value ?? "")
    .trim()
    .slice(0, MAX_TITLE);
  if (!title) throw new StuffError("Give the folder a name");
  return title;
};
const parseMembers = (raw) => {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : undefined;
  } catch {
    return undefined;
  }
};
const toPlace = (row) => {
  const memberIds = parseMembers(row.member_ids_json);
  return {
    id: row.id,
    parentId: isSection(row.parent_id ?? "") ? null : (row.parent_id ?? null),
    position: Number(row.position),
    title: row.title,
    ...(row.is_private ? { private: true } : {}),
    ...(row.owner_id ? { ownerId: row.owner_id } : {}),
    ...(memberIds ? { memberIds } : {}),
  };
};

/**
 * "Stuff": one section of the sidebar for channels, products, files and everything
 * else, in folders, the same for the whole company. Whether it shows at all is an item
 * of the sidebar itself, see src/features/bolster-hq/lib/sidebarLayout.ts.
 *
 * Only where something was put is kept here. What nobody moved is at the top, after what
 * has a place there, so new things show up by themselves. A place opens nothing: who may see a
 * channel or file is decided where it always is, and turning Stuff off brings back the
 * sidebar as it was.
 *
 * Every folder holds everything: the folders of Files too, not only those made here. They
 * used to take nothing but files, and people who had their company in folders there could
 * not put the finance channel in the folder "finance". Such a place is kept here and
 * changes nothing in Files. Files themselves do not get a place in a folder of Files:
 * Files moves them there for real.
 *
 * Places are handed out per person and not as one list of the workspace, because the id
 * of a private channel is its name. Someone who may not open a folder of Files is not told
 * what is in it: for them that is at the top, and folders made in it are nowhere.
 *
 * @param may `(userId, permission)`. Changing it needs "sidebar"
 * @param seenBy by kind, `(userId)` gives a function that says of an id whether this
 *   person may see that. Only asked when there are places of that kind
 * @param filePlace `(id, tx)` gives the `kind` and `parent_id` of a file, null without one
 * @param filesShownTo `(userId)` gives a function that says of the id of a file whether HQ
 *   shows it to this person. An admin may see more than that
 */
export function createStuff({
  db,
  may,
  broadcast,
  seenBy,
  filePlace,
  filesShownTo,
}) {
  const rowsOf = async (tx) =>
    (await tx.queryAll("SELECT * FROM stuff_places ORDER BY position, id")).map(
      toPlace,
    );

  /** Of these ids, those that this person may see. */
  const seen = async (userId, ids) => {
    const asked = new Map();
    for (const id of ids) {
      const name = KINDS.get(kindOf(id));
      if (name && !asked.has(name)) asked.set(name, await seenBy[name](userId));
    }
    return ids.filter((id) => {
      const maySee = asked.get(KINDS.get(kindOf(id)));
      return !maySee || maySee(refOf(id));
    });
  };

  const put = (tx, { id, parentId, position, title = "" }) =>
    tx.exec(
      `INSERT INTO stuff_places (id, parent_id, position, title) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET parent_id = excluded.parent_id, position = excluded.position`,
      [id, parentId, position, title],
    );

  /** Makes one change after the other, so that two people cannot put two folders in each
      other, or something in a folder that is being deleted. Holding the rows would not
      do: what nobody has moved yet has none. Reading goes on meanwhile. */
  const change = async (userId, work) => {
    if (!(await may(userId, "sidebar")))
      throw new StuffError(NOT_THE_SIDEBAR, 403);
    const done = await db.transaction(async (tx) => {
      if (tx.rowLock)
        await tx.exec("LOCK TABLE stuff_places IN EXCLUSIVE MODE");
      return work(tx, new Map((await rowsOf(tx)).map((p) => [p.id, p])));
    });
    // Without saying what. Everyone reads their own list again.
    broadcast("stuff_changed", {});
    return done;
  };

  /**
   * The places that this person is told of: of what they may see, in folders that they
   * are told of too.
   *
   * @param inFiles false leaves out what is in folders of Files, as if they could not open
   *   any of those
   */
  const toldTo = async (userId, { inFiles = true } = {}) => {
    const places = await rowsOf(db);
    const byId = new Map(places.map((p) => [p.id, p]));
    const mentioned = places.flatMap(({ id, parentId }) =>
      parentId ? [id, parentId] : [id],
    );
    const maySee = new Set(await seen(userId, [...new Set(mentioned)]));
    const told = new Map();
    const isTold = (id) => {
      if (told.has(id)) return told.get(id);
      told.set(id, false);
      const item = byId.get(id);
      if (
        isFolder(id) &&
        item.private &&
        item.ownerId &&
        item.ownerId !== userId &&
        !(item.memberIds ?? []).includes(userId)
      ) {
        return false;
      }
      const { parentId } = item;
      const isInSeen =
        !parentId ||
        (maySee.has(parentId) &&
          (inFiles || !isFile(parentId)) &&
          (!isFolder(parentId) || (byId.has(parentId) && isTold(parentId))));
      told.set(id, isInSeen && maySee.has(id));
      return told.get(id);
    };
    return { told: places.filter((p) => isTold(p.id)), places };
  };

  /**
   * Before a change of these: refuses those that this person does not see, with the same
   * answer as for what is not there. A folder that was made in a private one is no more
   * theirs than that is. They could know its id from before, and take it out for all to
   * see.
   *
   * Asked before the change, like all that is asked about a person: within it, it would
   * wait for a second connection.
   *
   * @returns says of an id whether it is somewhere that they do not see: its place is not
   *   told to them, or it is a folder of Files that HQ does not show them
   */
  const mustSee = async (userId, ids, parentIds = []) => {
    const { told, places } = await toldTo(userId);
    const toldIds = new Set(told.map((p) => p.id));
    const check = async (some, refusal) => {
      const isSeen = new Set(await seen(userId, some));
      if (
        some.some((id) => !isSeen.has(id) || (isFolder(id) && !toldIds.has(id)))
      )
        throw refusal();
    };
    await check(ids, gone);
    await check(parentIds.filter((id) => id != null).map(String), noFolder);
    const untold = new Set(
      places.map((p) => p.id).filter((id) => !toldIds.has(id)),
    );
    const isShown = await filesShownTo(userId);
    return (id) => untold.has(id) || (isFile(id) && !isShown(refOf(id)));
  };

  const readParent = async (tx, places, value) => {
    if (value == null) return null;
    const id = String(value);
    if (SECTIONS.includes(id)) return null;
    const isThere = isFile(id)
      ? (await filePlace(refOf(id), tx))?.kind === "folder"
      : isFolder(id) && places.has(id);
    if (!isThere) throw noFolder();
    return id;
  };

  /** What something is in. A file can be in two: in its folder in Files, and wherever
      someone put it here. In the trash it is in nothing: what is in it counts as at the
      top, until it is restored. */
  const around = async (tx, places, id) => {
    const place = places.get(id);
    const here = place ? [place.parentId] : [];
    if (!isFile(id)) return here;
    const file = await filePlace(refOf(id), tx);
    if (file?.trashed_at) return [];
    return file?.parent_id ? [...here, `file:${file.parent_id}`] : here;
  };

  /**
   * Whether something would be in itself, by any way up that this person sees. A refusal
   * for one that they do not see made no sense to them, and told them that there is one.
   *
   * So for others it can be in itself, and Files can make that so later as well, by moving
   * a folder into one that is in it here. Nothing breaks then, see `stuffTree` in
   * src/features/bolster-hq/stuff/tree.ts.
   */
  const isInItself = async (tx, places, id, isUnseen) => {
    const seenOnes = new Set();
    const up = [places.get(id).parentId];
    while (up.length) {
      const at = up.pop();
      if (at === id) return true;
      if (!at || seenOnes.has(at) || isUnseen(at)) continue;
      seenOnes.add(at);
      up.push(...(await around(tx, places, at)));
    }
    return false;
  };

  /** Whether it is in a folder of Files, also through folders that were made in one. */
  const isInFiles = (places, id) => {
    const passed = new Set();
    let at = places.get(id)?.parentId;
    while (at && isFolder(at) && !passed.has(at)) {
      passed.add(at);
      at = places.get(at)?.parentId;
    }
    return Boolean(at) && isFile(at);
  };

  return {
    /** @param inFiles whether the app that asks can show what is in a folder of Files. The
        ones from before that lost all of it, a whole section too. Without saying so they
        have it where it comes from. */
    list: async (userId, { inFiles = false } = {}) =>
      (await toldTo(userId, { inFiles })).told,

    /** @param moves `{ id, parentId, position, makesRoom }` of everything that gets a new
        place, all or nothing. Several when there was no room between two others. Those that
        only make room do not leave the folder that they are in: to who does not see that
        folder they are at the top, and they were taken out of it by whoever moved
        something else there. An app from before does not say which those are, and has
        everything that is in a folder of Files at the top or where it comes from. So of
        several that it sends, those stay */
    async place(userId, moves) {
      if (!Array.isArray(moves) || !moves.length || moves.length > MAX_MOVES)
        throw new StuffError("Nothing to move");
      const ids = moves.map((m) => readId(m?.id));
      const parentIds = moves.map((m) => m.parentId);
      const isUnseen = await mustSee(userId, ids, parentIds);
      await change(userId, async (tx, places) => {
        for (const [i, id] of ids.entries()) {
          if (isFolder(id) && !places.has(id)) throw gone();
          const isElsewhere =
            places.has(id) &&
            places.get(id).parentId !== (parentIds[i] ?? null);
          const makesRoom =
            moves[i].makesRoom ?? (moves.length > 1 && isInFiles(places, id));
          if (makesRoom && isElsewhere) continue;
          const place = {
            title: "",
            ...places.get(id),
            id,
            parentId: await readParent(tx, places, parentIds[i]),
            position: readPosition(moves[i].position),
          };
          if (isFile(id) && place.parentId && isFile(place.parentId))
            throw new StuffError("Move it to that folder in Files");
          places.set(id, place);
          if (await isInItself(tx, places, id, isUnseen))
            throw new StuffError("A folder cannot go inside itself");
          await put(tx, place);
        }
      });
    },

    async addFolder(userId, { title, parentId, position }) {
      await mustSee(userId, [], [parentId]);
      return change(userId, async (tx, places) => {
        const folder = {
          id: `folder:${crypto.randomUUID()}`,
          title: readTitle(title),
          parentId: await readParent(tx, places, parentId),
          position: readPosition(position),
        };
        await put(tx, folder);
        await tx.exec("UPDATE stuff_places SET owner_id = ? WHERE id = ?", [
          userId,
          folder.id,
        ]);
        return { ...folder, ownerId: userId };
      });
    },

    async renameFolder(userId, id, title) {
      await mustSee(userId, [readId(id)]);
      await change(userId, async (tx, places) => {
        if (!isFolder(id) || !places.has(id)) throw gone();
        await tx.exec("UPDATE stuff_places SET title = ? WHERE id = ?", [
          readTitle(title),
          id,
        ]);
      });
    },

    /** Sets privacy and invited members on a Stuff folder. Allowed for the folder's
        creator or an admin (or sidebar editors on legacy unowned folders). */
    async setFolderAccess(userId, id, { private: isPrivate, memberIds } = {}) {
      await mustSee(userId, [readId(id)]);
      const isAdmin = await may(userId, "admin");
      const maySidebar = await may(userId, "sidebar");
      const done = await db.transaction(async (tx) => {
        if (tx.rowLock)
          await tx.exec("LOCK TABLE stuff_places IN EXCLUSIVE MODE");
        const places = new Map((await rowsOf(tx)).map((p) => [p.id, p]));
        const folder = places.get(id);
        if (!isFolder(id) || !folder) throw gone();
        const mayChange =
          isAdmin ||
          folder.ownerId === userId ||
          (!folder.ownerId && maySidebar);
        if (!mayChange)
          throw new StuffError(
            "Only the folder's creator or an admin can change who sees it",
            403,
          );
        const nextPrivate =
          typeof isPrivate === "boolean" ? isPrivate : Boolean(folder.private);
        const nextOwner = folder.ownerId || userId;
        const cleanedMembers = Array.isArray(memberIds)
          ? [
              ...new Set(
                memberIds.map(String).filter((m) => m && m !== nextOwner),
              ),
            ]
          : (folder.memberIds ?? []);
        await tx.exec(
          "UPDATE stuff_places SET is_private = ?, owner_id = ?, member_ids_json = ? WHERE id = ?",
          [
            nextPrivate ? 1 : 0,
            nextOwner,
            cleanedMembers.length > 0 ? JSON.stringify(cleanedMembers) : null,
            id,
          ],
        );
      });
      broadcast("stuff_changed", {});
      return done;
    },

    /** Forgets where something was put. A folder is deleted, and what is in it takes its place: that can be something
        this person does not see. */
    async remove(userId, id) {
      await mustSee(userId, [readId(id)]);
      await change(userId, async (tx, places) => {
        const place = places.get(id);
        if (!place) return;
        const inside = isFolder(id)
          ? [...places.values()].filter((p) => p.parentId === id)
          : [];
        const forget = (gone) =>
          tx.exec("DELETE FROM stuff_places WHERE id = ?", [gone]);
        const isInFiles = Boolean(place.parentId) && isFile(place.parentId);
        // Files decides which files are in its folder. They are still where they are.
        for (const [i, child] of inside.entries())
          if (isInFiles && isFile(child.id)) await forget(child.id);
          else
            await put(tx, {
              ...child,
              parentId: place.parentId,
              position: place.position + i * STEP,
            });
        await forget(id);
      });
    },
  };
}
