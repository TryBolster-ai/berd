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
   for the whole company. */
const KINDS = new Map([
  ["folder", null],
  ["section", null],
  ["channel", "channels"],
  ["file", "files"],
  ["list", "lists"],
  ["mod", "mods"],
  ["product", null],
  ["page", null],
  ["dashboard", null],
  ["link", null],
]);
/** Those that things can be put in. HQ has the sections itself. */
const SECTIONS = ["section:products", "section:channels", "section:files"];
const MAX_MOVES = 1_000;
const MAX_TITLE = 60;
/** What was in a folder that is deleted goes in its place, this far apart. */
const STEP = 0.001;

const kindOf = (id) => id.slice(0, id.indexOf(":"));
const refOf = (id) => id.slice(id.indexOf(":") + 1);
const isFolder = (id) => kindOf(id) === "folder";
const gone = () => new StuffError("That is no longer there", 404);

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
const toPlace = (row) => ({
  id: row.id,
  parentId: row.parent_id ?? null,
  position: Number(row.position),
  title: row.title,
});

/**
 * "Stuff": one section of the sidebar for channels, products, files and everything
 * else, in folders, the same for the whole company. Whether it shows at all is an item
 * of the sidebar itself, see src/features/bolster-hq/lib/sidebarLayout.ts.
 *
 * Only where something was put is kept here. What nobody moved is in the section it
 * comes from, so new things show up by themselves. A place opens nothing: who may see a
 * channel or file is decided where it always is, a file stays where it is in Files, and
 * turning Stuff off brings back the sidebar as it was.
 *
 * Places are handed out per person and not as one list of the workspace, because the id
 * of a private channel is its name.
 *
 * @param may `(userId, permission)`. Changing it needs "sidebar"
 * @param seenBy by kind, `(userId)` gives a function that says of an id whether this
 *   person may see that. Only asked when there are places of that kind
 */
export function createStuff({ db, may, broadcast, seenBy }) {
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

  const readParent = (places, value) => {
    if (value == null) return null;
    const id = String(value);
    if (!SECTIONS.includes(id) && !(isFolder(id) && places.has(id)))
      throw new StuffError("That folder is no longer there", 404);
    return id;
  };

  return {
    async list(userId) {
      const places = await rowsOf(db);
      const ids = new Set(
        await seen(
          userId,
          places.map((p) => p.id),
        ),
      );
      return places.filter((p) => ids.has(p.id));
    },

    /** @param moves `{ id, parentId, position }` of everything that gets a new place,
        all or nothing. Several when there was no room between two others */
    async place(userId, moves) {
      if (!Array.isArray(moves) || !moves.length || moves.length > MAX_MOVES)
        throw new StuffError("Nothing to move");
      const ids = moves.map((m) => readId(m?.id));
      // The same answer for what is private and what is not there.
      if ((await seen(userId, ids)).length < ids.length) throw gone();
      await change(userId, async (tx, places) => {
        for (const [i, id] of ids.entries()) {
          if (isFolder(id) && !places.has(id)) throw gone();
          const place = {
            title: "",
            ...places.get(id),
            id,
            parentId: readParent(places, moves[i].parentId),
            position: readPosition(moves[i].position),
          };
          places.set(id, place);
          for (let up = place.parentId; up; up = places.get(up)?.parentId)
            if (up === id)
              throw new StuffError("A folder cannot go inside itself");
          await put(tx, place);
        }
      });
    },

    addFolder: (userId, { title, parentId, position }) =>
      change(userId, async (tx, places) => {
        const folder = {
          id: `folder:${crypto.randomUUID()}`,
          title: readTitle(title),
          parentId: readParent(places, parentId),
          position: readPosition(position),
        };
        await put(tx, folder);
        return folder;
      }),

    renameFolder: (userId, id, title) =>
      change(userId, async (tx, places) => {
        if (!isFolder(id) || !places.has(id)) throw gone();
        await tx.exec("UPDATE stuff_places SET title = ? WHERE id = ?", [
          readTitle(title),
          id,
        ]);
      }),

    /** Puts something back where it comes from, a section with all that people put in
        it. A folder is deleted, and what is in it takes its place: that can be something
        this person does not see. */
    async remove(userId, id) {
      if ((await seen(userId, [readId(id)])).length === 0) throw gone();
      await change(userId, async (tx, places) => {
        const place = places.get(id);
        if (!place) return;
        const inside = isFolder(id)
          ? [...places.values()].filter((p) => p.parentId === id)
          : [];
        for (const [i, child] of inside.entries())
          await put(tx, {
            ...child,
            parentId: place.parentId,
            position: place.position + i * STEP,
          });
        await tx.exec("DELETE FROM stuff_places WHERE id = ?", [id]);
      });
    },
  };
}
