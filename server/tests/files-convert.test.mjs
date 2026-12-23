import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

/* Another type for a column writes down what the cells only pointed to. What is written
   is there for everyone who can open the database, so nothing goes in that some of them
   may not see. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const done = async (method, path, as, body) => {
  const res = await hq.call(method, `/files${path}`, { as, body });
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
const table = async (as, id) =>
  (await done("GET", `/${id}/markdown`, as)).markdown;
const close = (id) =>
  done("POST", `/${id}/people`, "ana", { access: "private" });
const shows = async (id) =>
  JSON.stringify(
    await hq.db.queryAll(
      "SELECT props_json FROM hq_files WHERE id = ? OR parent_id = ?",
      [id, id],
    ),
  );

/** Jobs that everyone sees, and clients that they are for. */
const setUp = async (access) => {
  const jobs = await make("ana", { kind: "database", title: "Jobs", access });
  const clients = await make("ana", { kind: "database", title: "Clients" });
  const [ada, bo] = await add(
    "ana",
    clients,
    { title: "Ada Lovelace" },
    { title: "Bo Diddley" },
  );
  await change("ana", jobs, {
    do: "column.add",
    column: { id: "for", name: "For", type: "relation", databaseId: clients },
  });
  const [roof] = await add("ana", jobs, {
    title: "Roof",
    values: { for: [ada, bo] },
  });
  return { jobs, clients, ada, bo, roof };
};
const toType = (id, type, column = "for") =>
  change("ana", id, { do: "column.type", id: column, to: { type } });

test("names of a private database stay out of an open one, and it says how many", async () => {
  const { jobs, clients } = await setUp();
  await close(clients);
  const { leftOut } = await toType(jobs, "text");
  assert.deepEqual(leftOut, { names: 2, rows: 0 });
  assert.doesNotMatch(await shows(jobs), /Ada|Bo/);
  assert.doesNotMatch(await table("ben", jobs), /Ada|Bo/);
});

test("only the rows of it that are private stay out", async () => {
  const { jobs, ada } = await setUp();
  await close(ada);
  const { leftOut } = await toType(jobs, "multi");
  assert.deepEqual(leftOut, { names: 1, rows: 0 });
  assert.match(await table("ben", jobs), /Bo Diddley/);
  assert.doesNotMatch(await shows(jobs), /Ada/);
});

test("where the same people see both, all names come along", async () => {
  const { jobs, clients } = await setUp("private");
  await close(clients);
  const { leftOut } = await toType(jobs, "text");
  assert.deepEqual(leftOut, { names: 0, rows: 0 });
  assert.match(await table("ana", jobs), /Ada Lovelace, Bo Diddley/);
});

test("what HQ works out from a private database stays out too", async () => {
  const { jobs, clients } = await setUp();
  await change("ana", jobs, {
    do: "column.add",
    column: {
      id: "who",
      name: "Who",
      type: "rollup",
      relation: "for",
      column: "title",
      how: "all",
    },
  });
  await close(clients);
  assert.match(await table("ana", jobs), /Ada Lovelace.*Ada Lovelace/);
  const { leftOut } = await toType(jobs, "text", "who");
  assert.deepEqual(leftOut, { names: 1, rows: 0 });
  assert.doesNotMatch(await shows(jobs), /Ada|Bo/);
});

test("the words of a private row become no option that everyone sees", async () => {
  const jobs = await make("ana", { kind: "database", title: "Jobs" });
  await change("ana", jobs, {
    do: "column.add",
    column: { id: "note", name: "Note", type: "text" },
  });
  const rows = await add(
    "ana",
    jobs,
    { title: "Roof", values: { note: "Soon" } },
    { title: "Exit", values: { note: "Sell the company" } },
    { title: "Shed", values: { note: "Soon" } },
  );
  await close(rows[1]);
  await close(rows[2]);
  const { files, leftOut } = await toType(jobs, "select", "note");
  assert.deepEqual(leftOut, { names: 0, rows: 1 });
  const { options } = files[0].props.columns.find((c) => c.id === "note");
  assert.deepEqual(
    options.map((o) => o.name),
    ["Soon"],
  );
  assert.match(await table("ana", jobs), /Shed.*Soon/);
  assert.doesNotMatch(await table("ana", jobs), /Sell/);
  // It says the same as before when the column is a text again.
  await toType(jobs, "text", "note");
  assert.match(await table("ana", jobs), /Exit.*Sell the company/);
  assert.doesNotMatch(await table("ben", jobs), /Sell/);
});
