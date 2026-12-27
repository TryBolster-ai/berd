import crypto from "node:crypto";
import { canUserAccessChannel } from "../auth/auth.mjs";
import {
  changeList,
  changeMembers,
  COLLECTIONS,
  fromRow,
  insertItem,
  SETTINGS,
  updateItem,
} from "./collections.mjs";
import { forgetPlaces } from "../stuff/forget.mjs";
import { isUnusedPersonId } from "./personIds.mjs";
import {
  adminRefusal,
  isWebAddress,
  outcomeRefusal,
  refusal,
  sidebarProblem,
} from "./rights.mjs";

/* Applies one person's change to shared data. A change names one item and only
   what is different about it, so whatever else is stored stays as it is.

   Browsers used to send back everything they knew after each click. That deleted
   what they did not know: channels they may not see, and anything newer than their
   last update. */

class Refused extends Error {}

const KEEP_IDS_FOR_MS = 60 * 24 * 3600 * 1000;

/** Whether a person may see, and so change, an item. */
async function maySee(tx, name, item, userId) {
  if (name === "sidebarItems") {
    return (
      !item.private ||
      !item.ownerId ||
      item.ownerId === userId ||
      (item.memberIds ?? []).includes(userId)
    );
  }
  if (COLLECTIONS[name].members) return canUserAccessChannel(item, userId);
  const owner =
    name === "tasks" && item.channelId
      ? ["channels", item.channelId]
      : name === "brainDocs"
        ? ["connectedRepos", item.repoId]
        : null;
  if (!owner) return true;
  const [ownerName, id] = owner;
  const found = await find(tx, ownerName, id);
  return canUserAccessChannel(found, userId);
}

async function find(tx, name, id, lock = "") {
  const collection = COLLECTIONS[name];
  const row = await tx.queryOne(
    `SELECT * FROM ${collection.table} WHERE ${collection.fields[collection.key].column} = ?${lock}`,
    [id],
  );
  return row && fromRow(collection, row);
}

const usableId = (id) =>
  typeof id === "string" && id.trim() !== "" && id.length <= 240;

/* What a new place or person may be called inside HQ. Private conversations are
   kept under names like "dm:person:ana:ben", and brains in folders. A channel or
   brain with such a name, or one that differs by a space, opened them to anyone. */
const PLAIN_ID = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const HANDLE = /^@[a-z0-9][a-z0-9._-]{0,79}$/i;

/** Entries of a list, without anything that could not be shown. */
const entries = (value) =>
  (Array.isArray(value) ? value : []).filter(
    (e) => usableId(e) || (e && typeof e === "object" && usableId(e.id)),
  );

async function create(tx, name, change, userId) {
  const collection = COLLECTIONS[name];
  if (!usableId(change.key)) throw new Refused("This item has no usable id");
  if ((collection.members || name === "people") && !PLAIN_ID.test(change.key))
    throw new Refused("Use only letters, numbers and dashes in the name");
  const now = new Date().toISOString();
  const given = { ...change.value, [collection.key]: change.key };
  if (collection.createAgain && (await find(tx, name, change.key)))
    return update(
      tx,
      name,
      { ...change, op: "update", value: undefined, set: given },
      userId,
    );
  // Also when the person cannot see the one that is there, or they could replace
  // a private channel by creating one of the same name.
  if (await find(tx, name, change.key))
    throw new Refused("That name is already taken");
  if (name === "sidebarItems") {
    const problem = sidebarProblem(given);
    if (problem) throw new Refused(problem);
    if (given.kind !== "link") given.url = undefined;
    else if (!given.ownerId && userId) given.ownerId = userId;
  }
  if (name === "people") {
    // Given afterwards, by an admin.
    given.permissions = undefined;
    if (!(await isUnusedPersonId(tx, change.key)))
      throw new Refused("That person's id is already taken");
    const { handle, email } = given;
    if (!HANDLE.test(String(handle)))
      throw new Refused("A handle looks like @name");
    const same = await tx.queryOne(
      "SELECT id FROM users WHERE LOWER(handle) = ? OR (email <> '' AND LOWER(email) = ?)",
      [handle.toLowerCase(), String(email ?? "").toLowerCase()],
    );
    if (same) throw new Refused("That person is already here");
  }
  for (const list of Object.keys(collection.lists ?? {}))
    if (given[list] !== undefined || collection.members)
      given[list] = entries(given[list]);
  if (!(await maySee(tx, name, given, userId)))
    throw new Refused("You cannot add this here");
  if (collection.members) given.memberIds = await known(tx, given.memberIds);
  await insertItem(tx, collection, given, {
    ...(collection.created ? { created_at: now } : {}),
    ...(collection.updated ? { updated_at: now } : {}),
    ...(collection.newestFirst
      ? {
          sort_order:
            Number(
              (await tx.queryOne("SELECT MIN(sort_order) AS first FROM tasks"))
                ?.first ?? 0,
            ) - 1,
        }
      : {}),
  });
  if (name === "people") await joinOpenPlaces(tx, change.key);
  const value = await find(tx, name, change.key);
  return { change: { ...change, value }, before: null, after: value };
}

/** Of these ids, those of people here. An id of nobody would stay on a list for
    good, since nobody can be removed who is not listed. */
async function known(tx, ids) {
  if (ids.length === 0) return ids;
  const people = await tx.queryAll("SELECT id FROM users");
  return ids.filter((id) => people.some((p) => p.id === id));
}

/** Everyone is in every open place, and has a notepad to write in. */
async function joinOpenPlaces(tx, userId) {
  for (const place of Object.values(COLLECTIONS).filter((c) => c.members))
    for (const { id } of await tx.queryAll(
      `SELECT id FROM ${place.table} WHERE is_private = 0 ORDER BY id`,
    ))
      await changeMembers(tx, place, id, { add: [userId] });
  await tx.exec(
    `INSERT INTO notepad_blocks (id, owner_id, block_type, body, sort_order)
     VALUES (?, ?, 'note', '', 0) ON CONFLICT(id) DO NOTHING`,
    [`nb-${userId}`, userId],
  );
}

async function update(tx, name, change, userId) {
  const collection = COLLECTIONS[name];
  const before = await find(tx, name, change.key, tx.rowLock);
  // One answer for missing and private, so nobody learns that it exists.
  if (!before || !(await maySee(tx, name, before, userId)))
    throw new Refused("This is no longer available");
  const allowed = collection.editable ?? Object.keys(collection.fields);
  const set = {};
  for (const [field, value] of Object.entries(change.set ?? {}))
    if (
      allowed.includes(field) &&
      field !== collection.key &&
      !collection.lists?.[field]
    ) {
      if (
        name === "sidebarItems" &&
        field === "url" &&
        (before.kind !== "link" || !isWebAddress(value))
      ) {
        continue;
      }
      set[field] = value;
    }
  const lists = {};
  const stored = { ...set };
  for (const [field, place] of Object.entries(collection.lists ?? {})) {
    const edit = change.lists?.[field];
    if (!edit) continue;
    lists[field] = {
      add: entries(edit.add),
      remove: entries(edit.remove),
    };
    if (field === "memberIds")
      lists[field].add = await known(tx, lists[field].add);
    stored[field] = changeList(before[field], lists[field], place);
  }
  await updateItem(
    tx,
    collection,
    change.key,
    stored,
    collection.updated ? { updated_at: new Date().toISOString() } : {},
  );
  const after = await find(tx, name, change.key);
  // Someone may leave a private channel, but not move a page or task to a place
  // they cannot see.
  if (!collection.members && !(await maySee(tx, name, after, userId)))
    throw new Refused("You cannot move this there");
  return {
    change: {
      ...change,
      set: Object.fromEntries(
        Object.keys(set).map((field) => [field, after[field] ?? null]),
      ),
      lists,
    },
    before,
    after,
  };
}

async function remove(tx, name, change, userId) {
  const collection = COLLECTIONS[name];
  if (!collection.removable) throw new Refused("This cannot be deleted");
  const before = await find(tx, name, change.key, tx.rowLock);
  if (!before || !(await maySee(tx, name, before, userId)))
    throw new Refused("This is no longer available");
  if (name === "channels") {
    await emptyChannel(tx, before);
  } else if (name === "people") {
    await tx.exec("DELETE FROM auth_sessions WHERE user_id = ?", [change.key]);
    await tx.exec("DELETE FROM user_credentials WHERE user_id = ?", [
      change.key,
    ]);
    await tx.exec(
      "INSERT INTO removed_people (id) VALUES (?) ON CONFLICT(id) DO NOTHING",
      [change.key],
    );
    // Or their Google account would open whoever has a similar name next.
    await tx.exec("DELETE FROM sso_identities WHERE user_id = ?", [change.key]);
    // Including private places the person deleting them cannot see.
    for (const place of Object.values(COLLECTIONS).filter((c) => c.members))
      for (const { id } of await tx.queryAll(
        `SELECT id FROM ${place.table} ORDER BY id`,
      ))
        await changeMembers(tx, place, id, { remove: [change.key] });
  }
  await tx.exec(`DELETE FROM ${collection.table} WHERE id = ?`, [change.key]);
  return { change, before, after: null };
}

/* A channel's name can be used again. Whatever still pointed at the old one would
   then open for the people in the new one, so nothing may be left behind. */
async function emptyChannel(tx, channel) {
  const inChannel = "SELECT id FROM";
  for (const [table, where] of [
    ["messages", "thread_key = ?"],
    [
      "wf_runs",
      `workflow_id IN (${inChannel} wf_workflows WHERE channel_id = ?)`,
    ],
    ["wf_workflows", "channel_id = ?"],
    [
      "wf_list_items",
      `list_id IN (${inChannel} wf_lists WHERE channel_id = ?)`,
    ],
    ["wf_lists", "channel_id = ?"],
    ["routine_runs", "channel_id = ?"],
  ])
    await tx.exec(`DELETE FROM ${table} WHERE ${where}`, [channel.id]);
  // Or the next channel of this name would start in the folder of this one.
  await forgetPlaces(tx, [`channel:${channel.id}`]);
  // Work from an open channel stays with whoever is to do it.
  await tx.exec(
    channel.private
      ? "DELETE FROM tasks WHERE channel_id = ?"
      : "UPDATE tasks SET channel_id = NULL WHERE channel_id = ?",
    [channel.id],
  );
  // Meetings and emails stay with whoever added them. Files from its chat are
  // deleted with the channel, by the route, because that also empties storage.
  await tx.exec(
    "UPDATE blob_objects SET channel_id = ? WHERE channel_id = ? AND category <> 'chat'",
    [`gone:${crypto.randomUUID()}`, channel.id],
  );
}

async function setSettings(tx, change, saveSetting) {
  const set = {};
  for (const [key, value] of Object.entries(change.set ?? {}))
    if (SETTINGS[key]) set[key] = SETTINGS[key].clean(value);
  for (const [key, value] of Object.entries(set))
    await saveSetting(key, value, tx);
  return { change: { ...change, set } };
}

/* Each line of a notepad is saved by itself, after the line it follows. Sending
   the whole page lost what was written on another device. */
async function putNotepadLines(tx, change) {
  const owner = await find(tx, "people", change.key, tx.rowLock);
  if (!owner) throw new Refused("This notepad is no longer available");
  const rows = await tx.queryAll(
    "SELECT id FROM notepad_blocks WHERE owner_id = ? ORDER BY sort_order",
    [change.key],
  );
  const order = rows.map((r) => r.id);
  const lines = (Array.isArray(change.lines) ? change.lines : [])
    .filter((l) => usableId(l?.block?.id))
    .map(({ block, after }) => ({
      block: {
        id: block.id,
        type: block.type === "task" ? "task" : "note",
        text: block.text == null ? undefined : String(block.text),
        taskId: block.taskId == null ? undefined : String(block.taskId),
      },
      after: usableId(after) ? after : null,
    }));
  for (const { block, after } of lines) {
    const values = [block.type, block.text ?? null, block.taskId ?? null];
    if (order.includes(block.id)) {
      await tx.exec(
        "UPDATE notepad_blocks SET block_type = ?, body = ?, task_id = ? WHERE id = ?",
        [...values, block.id],
      );
      continue;
    }
    const taken = await tx.queryOne(
      "SELECT id FROM notepad_blocks WHERE id = ?",
      [block.id],
    );
    if (taken) throw new Refused("This line belongs to another notepad");
    const at = after === null ? 0 : order.indexOf(after) + 1 || order.length;
    order.splice(at, 0, block.id);
    await tx.exec(
      `INSERT INTO notepad_blocks (id, owner_id, block_type, body, task_id, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [block.id, change.key, ...values, at],
    );
  }
  for (const [i, id] of order.entries())
    await tx.exec("UPDATE notepad_blocks SET sort_order = ? WHERE id = ?", [
      i,
      id,
    ]);
  return { change: { ...change, lines } };
}

/* Without sign-in HQ runs on one person's own computer, and nothing is held back:
   the person on screen is whoever was picked last. */
async function applyIfAllowed(db, tx, change, userId, signInRequired) {
  if (!signInRequired) return apply(db, tx, change, userId);
  // Held until the end, so two admins cannot each remove the other as the last.
  const people = (
    change.collection === "people"
      ? await tx.queryAll(`SELECT * FROM users ORDER BY id${tx.rowLock}`)
      : await tx.queryAll("SELECT * FROM users WHERE id = ?", [userId])
  ).map((row) => fromRow(COLLECTIONS.people, row));
  const actor = people.find((p) => p.id === userId);
  const reason = refusal(change, actor);
  if (reason) throw new Refused(reason);
  const done = await apply(db, tx, change, userId);
  const undone = outcomeRefusal(done, actor) ?? adminRefusal(done, people);
  if (undone) throw new Refused(undone);
  return done;
}

function apply(db, tx, change, userId) {
  if (change.collection === "settings")
    return setSettings(tx, change, (...args) => db.setMeta(...args));
  if (change.collection === "dailyNotepads") return putNotepadLines(tx, change);
  if (!Object.hasOwn(COLLECTIONS, change.collection))
    throw new Refused("HQ does not know this kind of item");
  const run = { create, update, delete: remove }[change.op];
  if (!run) throw new Refused("HQ does not know this change");
  return run(tx, change.collection, change, userId);
}

/**
 * Applies a change once, however often it is sent.
 *
 * Returns `applied` with the change as stored, `repeated`, or `refused` with a
 * reason for the person.
 */
export async function applyChange(
  db,
  sent,
  userId,
  { signInRequired = true } = {},
) {
  const change = {
    id: usableId(sent?.id) ? sent.id : crypto.randomUUID(),
    collection: String(sent?.collection ?? ""),
    key: String(sent?.key ?? ""),
    // As text, like the rest: a list with one word in it was let through by the
    // rules, which compare it, and still found the right function here.
    op: String(sent?.op ?? ""),
    ...(sent?.value && typeof sent.value === "object"
      ? { value: sent.value }
      : {}),
    ...(sent?.set && typeof sent.set === "object" ? { set: sent.set } : {}),
    ...(sent?.lists && typeof sent.lists === "object"
      ? { lists: sent.lists }
      : {}),
    ...(sent?.lines ? { lines: sent.lines } : {}),
  };
  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.queryOne(
        `INSERT INTO workspace_changes (id, user_id, applied_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO NOTHING RETURNING id`,
        [change.id, userId, now.toISOString()],
      );
      if (!claimed) return { status: "repeated", id: change.id };
      const result = await applyIfAllowed(
        db,
        tx,
        change,
        userId,
        signInRequired,
      );
      return { status: "applied", id: change.id, ...result };
    });
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    return { status: "refused", id: change.id, error: err.message };
  }
}

/** Forgets old change ids. No browser still repeats a change after that long. */
export const forgetOldChanges = (db) =>
  db.exec("DELETE FROM workspace_changes WHERE applied_at < ?", [
    new Date(Date.now() - KEEP_IDS_FOR_MS).toISOString(),
  ]);
