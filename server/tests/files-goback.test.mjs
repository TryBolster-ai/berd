import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

/* Putting a whole database back to before an entry of its history: what the person reads
   first, what stays because it is not theirs, and what can no longer come back. That it
   is exactly as it was is in files-goback-random.test.mjs. */

let hq;
before(async () => {
  hq = await startServer();
  await hq.join("cleo");
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const ask = (method, path, as, body) =>
  hq.call(method, `/files${path}`, { as, body });
const done = async (method, path, as, body) => {
  const res = await ask(method, path, as, body);
  assert.equal(res.status, 200, `${method} ${path}: ${JSON.stringify(res)}`);
  return res.body;
};
const make = async (as, input) =>
  (await done("POST", "", as, { access: "public", ...input })).file.id;
const change = (as, id, ...changes) =>
  done("POST", `/${id}/database`, as, { changes });
const add = async (as, id, ...rows) =>
  (await done("POST", `/${id}/database/rows`, as, { rows })).files.map(
    (f) => f.id,
  );
const edit = (as, id, row, values) =>
  done("PATCH", `/${id}/database/rows`, as, { rows: [{ id: row, values }] });
const trash = (as, id, ...ids) =>
  done("POST", `/${id}/database/trash`, as, { ids });
const entries = async (as, id) =>
  (await done("GET", `/${id}/history`, as)).events;
const table = async (as, id) =>
  (await done("GET", `/${id}/markdown`, as)).markdown;

const price = { id: "price", name: "Price", type: "number" };
/** Public, so that Ben can change what Ana made. */
const jobs = async () => {
  const id = await make("ana", { kind: "database", title: "Jobs" });
  await change("ana", id, { do: "column.add", column: price });
  const rows = await add(
    "ana",
    id,
    ...["Roof", "Shed", "Barn"].map((title, i) => ({
      title,
      values: { price: i + 1 },
    })),
  );
  return { id, rows };
};
/** An entry that stands for this moment, made by something that changes nothing else. */
const markNow = async (id) => {
  const name = `Mark ${Math.random()}`;
  const [column] = (await done("GET", `/${id}`, "ana")).file.props.columns;
  await change("ana", id, {
    do: "column.change",
    id: column.id,
    set: { name },
  });
  const [entry] = await entries("ana", id);
  assert.equal(entry.kind, "columns");
  return entry.id;
};
const look = (as, id, eventId) =>
  done("POST", `/${id}/database/before`, as, { eventId });
const goBack = async (as, id, eventId) => {
  const { state } = await look(as, id, eventId);
  return done("POST", `/${id}/database/back`, as, { eventId, state });
};

test("it says what changes, and brings back rows, columns and cells as one entry", async () => {
  const { id, rows } = await jobs();
  const before = await table("ana", id);
  const mark = await markNow(id);
  await edit("ben", id, rows[0], { price: 100 });
  await trash("ben", id, rows[1]);
  const [garage] = await add("ben", id, { title: "Garage" });
  await change(
    "ben",
    id,
    { do: "column.remove", id: "price" },
    { do: "column.add", column: { id: "note", name: "Note", type: "text" } },
    { do: "view.add", view: { id: "v2", name: "Wall", type: "board" } },
  );
  await edit("ben", id, garage, { note: "Red door" });

  const says = await look("ben", id, mark);
  assert.deepEqual(says.rows, {
    changed: { count: 1, names: ["Roof"] },
    back: { count: 1, names: ["Shed"] },
    gone: { count: 1, names: ["Garage"] },
    away: { count: 0, names: [] },
    placed: 0,
  });
  assert.deepEqual(says.columns.map((c) => [c.did, c.name ?? c.to]).sort(), [
    ["added", "Price"],
    ["removed", "Note"],
    ["renamed", "Name"],
  ]);
  assert.equal(says.views, 1);
  assert.deepEqual(says.stays, {
    readOnly: 0,
    moved: 0,
    lost: 0,
    columns: [],
    alone: [],
  });
  const count = (await entries("ana", id)).length;

  const { eventId } = await goBack("ben", id, mark);
  assert.equal(await table("ana", id), before);
  const list = await entries("ana", id);
  assert.equal(list.length, count + 1);
  assert.deepEqual(
    { ...list[0], detail: { ...list[0].detail, columns: undefined } },
    {
      ...list[0],
      id: eventId,
      kind: "putBack",
      userId: "ben",
      canGoBack: true,
      detail: {
        before: list.find((e) => e.id === mark).createdAt,
        columns: undefined,
        settings: [],
        columnOrder: false,
        views: 1,
        rows: 3,
      },
    },
  );
  // On the page of a row it is about that row.
  const [own] = await entries("ana", rows[0]);
  assert.equal(own.kind, "putBack");
  assert.deepEqual(own.detail.cells, [{ column: "price", from: 100, to: 1 }]);

  // What came after is not lost: the row is in the trash, and the column with what was
  // in it among the deleted ones.
  await done("POST", `/${id}/database/trash`, "ben", {
    ids: [garage],
    back: true,
  });
  await change("ben", id, { do: "column.restore", id: "note" });
  assert.match(await table("ana", id), /Garage.*Red door/);
});

test("rows someone may not see stay as they are, and nobody hears of them", async () => {
  const { id, rows } = await jobs();
  await done("POST", `/${rows[0]}/people`, "ana", { access: "private" });
  const mark = await markNow(id);
  await edit("ana", id, rows[0], { price: 100 });
  await edit("ana", id, rows[1], { price: 200 });
  const secret = (await entries("ana", id)).find(
    (e) => e.fileId === rows[0] && e.kind === "cells",
  );

  const says = await look("ben", id, mark);
  assert.deepEqual(says.rows.changed, { count: 1, names: ["Shed"] });
  assert.equal(says.stays.readOnly, 0);
  assert.doesNotMatch(JSON.stringify(says), /Roof/);
  await goBack("ben", id, mark);
  assert.match(await table("ana", id), /Roof.*100/);
  assert.match(await table("ana", id), /Shed.*2 /);
  assert.equal((await entries("ben", id))[0].detail.rows, 1);
  assert.doesNotMatch(JSON.stringify(await entries("ben", id)), /Roof/);

  // Nor can he go by an entry that is about it, which looks like one that is not there.
  for (const eventId of [secret.id, "no-such-entry", undefined]) {
    const res = await ask("POST", `/${id}/database/before`, "ben", { eventId });
    assert.equal(res.status, 404);
    assert.match(res.body.error, /no longer in the history/);
  }
  await goBack("ana", id, secret.id);
  assert.match(await table("ana", id), /Roof.*1 /);
});

test("rows someone may only look at stay, and it says how many", async () => {
  const { id, rows } = await jobs();
  const mark = await markNow(id);
  await edit("ana", id, rows[0], { price: 100 });
  await edit("ana", id, rows[1], { price: 200 });
  await done("POST", `/${rows[0]}/people`, "ana", {
    access: "public",
    everyone: "viewer",
  });
  const says = await look("ben", id, mark);
  assert.deepEqual([says.rows.changed.count, says.stays.readOnly], [1, 1]);
  await goBack("ben", id, mark);
  assert.match(await table("ana", id), /Roof.*100/);
  assert.match(await table("ana", id), /Shed.*2 /);
});

test("a row that was deleted forever cannot come back, which is said", async () => {
  const { id, rows } = await jobs();
  await done("POST", `/${rows[2]}/people`, "ana", { access: "private" });
  const mark = await markNow(id);
  await trash("ana", id, rows[1], rows[2]);
  const later = await markNow(id);
  await done("DELETE", `/${rows[1]}`, "ana");
  await done("DELETE", `/${rows[2]}`, "ana");

  // Ben never knew of the private one.
  assert.equal((await look("ana", id, mark)).stays.lost, 2);
  assert.equal((await look("ben", id, mark)).stays.lost, 1);
  assert.doesNotMatch(JSON.stringify(await look("ben", id, mark)), /Shed|Barn/);
  // They were in the trash by then.
  assert.equal((await look("ana", id, later)).stays.lost, 0);
  await goBack("ana", id, mark);
  assert.match(await table("ana", id), /Roof/);
  assert.doesNotMatch(await table("ana", id), /Shed|Barn/);
});

test("a row goes back to where it was only when the same people can open it", async () => {
  const { id, rows } = await jobs();
  const open = await make("ana", { kind: "folder", title: "Old" });
  const shut = await make("ana", {
    kind: "folder",
    title: "Private",
    access: "private",
  });
  const mark = await markNow(id);
  await done("PATCH", `/${rows[0]}`, "ana", { parentId: open });
  await done("PATCH", `/${rows[1]}`, "ana", { parentId: shut });
  assert.equal((await look("ben", id, mark)).stays.moved, 0);
  assert.equal((await look("ana", id, mark)).stays.moved, 1);
  await goBack("ana", id, mark);
  const text = await table("ana", id);
  assert.match(text, /Roof/);
  assert.doesNotMatch(text, /Shed/);
  assert.doesNotMatch(await table("ben", id), /Shed/);
});

test("when someone changes the database meanwhile, nothing happens", async () => {
  const { id, rows } = await jobs();
  const mark = await markNow(id);
  await edit("ana", id, rows[0], { price: 100 });
  const { state } = await look("ana", id, mark);
  for (const more of [
    () => edit("ben", id, rows[1], { price: 200 }),
    // Nothing for the history, but it would be lost too.
    () =>
      change("ben", id, { do: "view.change", id: "first", set: { name: "x" } }),
    () =>
      change("ben", id, { do: "view.change", id: "first", set: { name: "y" } }),
  ]) {
    await more();
    const before = await table("ana", id);
    const res = await ask("POST", `/${id}/database/back`, "ana", {
      eventId: mark,
      state,
    });
    assert.equal(res.status, 409);
    assert.equal(await table("ana", id), before);
  }
  const res = await ask("POST", `/${id}/database/back`, "ana", {
    eventId: mark,
  });
  assert.equal(res.status, 409);
});

test("what was changed and changed back since is no change", async () => {
  const { id, rows } = await jobs();
  const mark = await markNow(id);
  await edit("ana", id, rows[0], { price: 100 });
  const after = await table("ana", id);
  const undo = await goBack("ana", id, mark);
  const back = (moment) => ask("POST", `/${id}/database/back`, "ana", moment);
  await edit("ana", id, rows[1], { price: 200 });
  assert.equal((await back(undo)).status, 409);
  await edit("ana", id, rows[1], { price: 2 });
  const { status, body: redo } = await back(undo);
  assert.equal(status, 200);
  assert.equal(await table("ana", id), after);
  // Its answer is the way back again.
  assert.equal((await back(redo)).status, 200);
  assert.match(await table("ana", id), /Roof.*1 /);
});

test("sent twice after a lost answer, it happens once", async () => {
  const { id, rows } = await jobs();
  const mark = await markNow(id);
  await edit("ana", id, rows[0], { price: 100 });
  const { state } = await look("ana", id, mark);
  const body = { eventId: mark, state, key: "k1" };
  const first = await done("POST", `/${id}/database/back`, "ana", body);
  const again = await done("POST", `/${id}/database/back`, "ana", body);
  assert.deepEqual(again, first);
  // And there is nothing left to put back.
  assert.equal((await look("ana", id, first.eventId)).isEmpty, false);
  await goBack("ana", id, first.eventId);
  assert.match(await table("ana", id), /Roof.*100/);
});

test("one entry of an import goes back to before all of its rows", async () => {
  const { id } = await jobs();
  const before = await table("ana", id);
  await add(
    "ana",
    id,
    ...Array.from({ length: 40 }, (_, i) => ({ title: `Row ${i}` })),
  );
  const made = (await entries("ana", id)).filter((e) => /^Row/.test(e.title));
  assert.equal(made.length, 40);
  assert.equal((await look("ana", id, made[7].id)).rows.gone.count, 40);
  await goBack("ana", id, made[7].id);
  assert.equal(await table("ana", id), before);
});

test("entries from before HQ kept steps are shown without the offer", async () => {
  const { id, rows } = await jobs();
  await edit("ana", id, rows[0], { price: 100 });
  await hq.db.exec("DELETE FROM hq_database_past");
  await hq.db.exec("UPDATE hq_file_events SET step = NULL, database_id = NULL");
  const old = await entries("ana", id);
  assert.ok(old.every((e) => e.canGoBack === false));
  const res = await ask("POST", `/${id}/database/before`, "ana", {
    eventId: old[0].id,
  });
  assert.equal(res.status, 404);
  await edit("ana", id, rows[0], { price: 200 });
  const list = await entries("ana", id);
  assert.deepEqual(list.map((e) => e.canGoBack).slice(0, 2), [true, false]);
  await goBack("ana", id, list[0].id);
  assert.match(await table("ana", id), /Roof.*100/);
});

test("a relation comes back on both sides, and not in a database one cannot change", async () => {
  const { id, rows } = await jobs();
  const clients = await make("ana", { kind: "database", title: "Clients" });
  const [ada] = await add("ana", clients, { title: "Ada" });
  await change("ana", id, {
    do: "column.add",
    column: {
      id: "for",
      name: "For",
      type: "relation",
      databaseId: clients,
    },
    both: "Jobs",
  });
  await edit("ana", id, rows[0], { for: [ada] });
  const [here, there] = [await table("ana", id), await table("ana", clients)];
  assert.match(there, /Ada.*Roof/);
  const mark = await markNow(id);
  await change("ana", id, { do: "column.remove", id: "for" });
  assert.doesNotMatch(await table("ana", clients), /Roof/);
  // The people of the other database find out where their column went.
  const [gone] = await entries("ana", clients);
  assert.deepEqual(gone.detail.columns, [{ did: "removed", name: "Jobs" }]);

  await done("POST", `/${clients}/people`, "ana", {
    access: "public",
    everyone: "viewer",
  });
  assert.deepEqual((await look("ben", id, mark)).stays.alone, ["For"]);
  assert.deepEqual((await look("ana", id, mark)).stays.alone, []);
  await goBack("ana", id, mark);
  assert.equal(await table("ana", id), here);
  assert.equal(await table("ana", clients), there);

  // Back to before it was there. Ben cannot take it out of the other database.
  const added = (await entries("ana", id)).find((e) =>
    e.detail.columns?.some((c) => c.did === "added" && c.name === "For"),
  );
  assert.deepEqual((await look("ben", id, added.id)).stays.columns, ["For"]);
  await goBack("ben", id, added.id);
  assert.match(await table("ana", id), /For/);
  assert.equal(await table("ana", clients), there);
  await goBack("ana", id, added.id);
  assert.doesNotMatch(await table("ana", id), /For/);
  assert.doesNotMatch(await table("ana", clients), /Roof/);
});
