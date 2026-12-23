import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createDatabases } from "../files/database/index.mjs";
import { createSteps } from "../files/database/steps.mjs";
import { databaseTools } from "../files/database/tools.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* Databases as two people use them: over HTTP, at the same moment. */

let hq;
/** Which files browsers were told about. */
let told;

before(async () => {
  hq = await startServer();
  const { files } = hq.server;
  const now = () => new Date().toISOString();
  files.databases = createDatabases({
    ...files,
    db: hq.db,
    steps: createSteps({ now }),
    now,
    announce: async (fileId, { tree = false } = {}) =>
      told.push([fileId, tree]),
  });
});
after(() => hq.close());
beforeEach(async () => {
  await clearFiles(hq.db);
  told = [];
});

const post = async (as, path, body, method = "POST") => {
  const res = await hq.call(method, `/files${path}`, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const make = async (as = "ana", more = {}) =>
  (await post(as, "", { kind: "database", title: "Jobs", ...more })).file.id;
const change = (as, id, ...changes) => post(as, `/${id}/database`, { changes });
const add = async (as, id, rows, more = {}) =>
  (await post(as, `/${id}/database/rows`, { rows, ...more })).files;
const edit = (as, id, rows) =>
  post(as, `/${id}/database/rows`, { rows }, "PATCH");
const get = async (as, id) =>
  (await hq.call("GET", `/files/${id}`, { as })).body.file;
const markdown = async (as, id) =>
  (await hq.call("GET", `/files/${id}/markdown`, { as })).body.markdown;

const price = { id: "price", name: "Price", type: "number" };
const stage = {
  id: "stage",
  name: "Stage",
  type: "select",
  options: [
    { id: "o1", name: "Open", color: "blue" },
    { id: "o2", name: "Won", color: "green" },
  ],
};

test("a new row is a page in the database with its values", async () => {
  const id = await make();
  await change("ana", id, { do: "column.add", column: price });
  const [row] = await add("ben", id, [
    { title: "Roof", values: { price: 12 } },
  ]);
  assert.equal(row.kind, "page");
  assert.equal(row.parentId, id);
  assert.deepEqual(row.props.values, { price: 12 });
  assert.match(await markdown("ana", id), /\| Roof \|.*12 \|/);
});

test("two people who change different cells of a row both keep their change", async () => {
  const id = await make();
  await change(
    "ana",
    id,
    { do: "column.add", column: price },
    { do: "column.add", column: stage },
  );
  const [row] = await add("ana", id, [{ title: "Roof" }]);
  await Promise.all([
    edit("ana", id, [{ id: row.id, values: { price: 5 } }]),
    edit("ben", id, [{ id: row.id, values: { stage: "o1" } }]),
    edit("ben", id, [{ id: row.id, title: "New roof" }]),
  ]);
  const now = await get("ana", row.id);
  assert.deepEqual(now.props.values, { price: 5, stage: "o1" });
  assert.equal(now.title, "New roof");
});

test("two people who change columns and views at once both keep their change", async () => {
  const id = await make();
  await Promise.all([
    change("ana", id, { do: "column.add", column: price }),
    change("ben", id, { do: "column.add", column: stage }),
    change("ana", id, { do: "view.add", view: { id: "v2", type: "board" } }),
    change("ben", id, {
      do: "view.column",
      id: "first",
      column: "tags",
      set: { width: 300 },
    }),
    change("ana", id, { do: "view.change", id: "first", set: { name: "All" } }),
  ]);
  const { props } = await get("ana", id);
  assert.deepEqual(props.columns.map((c) => c.id).sort(), [
    "price",
    "stage",
    "tags",
    "title",
  ]);
  assert.equal(props.views.length, 2);
  const first = props.views.find((v) => v.id === "first");
  assert.equal(first.name, "All");
  assert.equal(first.columns.tags.width, 300);
});

test("a change with a mistake in it changes nothing", async () => {
  const id = await make();
  await change("ana", id, { do: "column.add", column: price });
  const [one, two] = await add("ana", id, [{ title: "1" }, { title: "2" }]);
  const res = await hq.call("PATCH", `/files/${id}/database/rows`, {
    as: "ana",
    body: {
      rows: [
        { id: one.id, values: { price: 1 } },
        { id: two.id, values: { price: "many" } },
      ],
    },
  });
  assert.equal(res.status, 400);
  assert.equal((await get("ana", one.id)).props.values.price, undefined);
});

test("someone who may only look changes neither rows nor columns", async () => {
  const id = await make();
  const [row] = await add("ana", id, [{ title: "Roof" }]);
  await post("ana", `/${id}/people`, { access: "public", everyone: "viewer" });
  for (const [method, path, body] of [
    ["PATCH", "/rows", { rows: [{ id: row.id, title: "Mine" }] }],
    ["POST", "/rows", { rows: [{ title: "Mine" }] }],
    ["POST", "/trash", { ids: [row.id] }],
    ["POST", "", { changes: [{ do: "column.add", column: price }] }],
  ]) {
    const res = await hq.call(method, `/files/${id}/database${path}`, {
      as: "ben",
      body,
    });
    assert.equal(res.status, 403, path);
  }
  assert.match(await markdown("ben", id), /Roof/);
});

test("a row of another database cannot be reached through this one", async () => {
  const mine = await make("ben");
  const other = await make("ana", { access: "private" });
  const [row] = await add("ana", other, [{ title: "Secret" }]);
  const res = await hq.call("PATCH", `/files/${mine}/database/rows`, {
    as: "ben",
    body: { rows: [{ id: row.id, title: "Mine" }] },
  });
  assert.equal(res.status, 404);
});

test("another type for a column takes the values along", async () => {
  const id = await make();
  await change("ana", id, {
    do: "column.add",
    column: { id: "note", name: "Note", type: "text" },
  });
  const [a, b] = await add("ana", id, [
    { title: "a", values: { note: "12.5" } },
    { title: "b", values: { note: "none" } },
  ]);
  await change("ana", id, {
    do: "column.type",
    id: "note",
    to: { type: "number" },
  });
  assert.equal((await get("ana", a.id)).props.values.note, 12.5);
  assert.equal("note" in (await get("ana", b.id)).props.values, false);
});

test("a relation shows on both sides, can be changed on both, and goes on both", async () => {
  const jobs = await make();
  const clients = await make("ana", { title: "Clients" });
  const [roof, paint] = await add("ana", jobs, [
    { title: "Roof" },
    { title: "Paint" },
  ]);
  const [miller] = await add("ana", clients, [{ title: "Miller" }]);
  await change("ana", jobs, {
    do: "column.add",
    column: {
      id: "client",
      name: "Client",
      type: "relation",
      databaseId: clients,
    },
    both: "Jobs",
  });
  const mirror = (await get("ana", clients)).props.columns.find(
    (c) => c.type === "relation",
  );
  assert.equal(mirror.mirrorOf, "client");
  await edit("ana", jobs, [{ id: roof.id, values: { client: [miller.id] } }]);
  assert.match(await markdown("ana", clients), /Miller.*Roof/);

  // From the other side: Paint instead of Roof.
  await edit("ana", clients, [
    { id: miller.id, values: { [mirror.id]: [paint.id] } },
  ]);
  assert.equal("client" in (await get("ana", roof.id)).props.values, false);
  assert.deepEqual((await get("ana", paint.id)).props.values.client, [
    miller.id,
  ]);

  await change("ana", jobs, { do: "column.remove", id: "client" });
  assert.equal(
    (await get("ana", clients)).props.columns.some(
      (c) => c.type === "relation",
    ),
    false,
  );
});

/** Jobs that link to clients, on both sides, with Roof for Miller. */
async function linkedDatabases() {
  const jobs = await make();
  const clients = await make("ana", { title: "Clients" });
  const [miller] = await add("ana", clients, [{ title: "Miller" }]);
  const column = {
    id: "client",
    name: "Client",
    type: "relation",
    databaseId: clients,
  };
  await change("ana", jobs, { do: "column.add", column, both: "Jobs" });
  await add("ana", jobs, [{ title: "Roof", values: { client: [miller.id] } }]);
  const columnOf = async (id, type = "relation") =>
    (await get("ana", id)).props.columns.find((c) => c.type === type);
  return { jobs, clients, columnOf };
}

test("a relation that was deleted comes back on both sides", async () => {
  const { jobs, clients, columnOf } = await linkedDatabases();
  await change("ana", jobs, { do: "column.remove", id: "client" });
  assert.doesNotMatch(await markdown("ana", clients), /Roof/);
  await change("ana", jobs, { do: "column.restore", id: "client" });
  assert.match(await markdown("ana", clients), /Miller.*Roof/);

  // From the other side.
  const mirror = await columnOf(clients);
  await change("ana", clients, { do: "column.remove", id: mirror.id });
  assert.equal((await columnOf(jobs)).mirror, null);
  await change("ana", clients, { do: "column.restore", id: mirror.id });
  assert.equal((await columnOf(jobs)).mirror, mirror.id);
  assert.match(await markdown("ana", clients), /Miller.*Roof/);
});

test("a relation that became text and is one again shows on both sides", async () => {
  const { jobs, clients, columnOf } = await linkedDatabases();
  const column = await columnOf(jobs);
  await change("ana", jobs, {
    do: "column.type",
    id: "client",
    to: { type: "text" },
  });
  assert.equal(await columnOf(clients), undefined);
  await change("ana", jobs, { do: "column.put", column });
  assert.equal((await columnOf(clients)).mirrorOf, "client");
});

test("one side of a relation stays away when the other is gone for good", async () => {
  const { jobs, clients, columnOf } = await linkedDatabases();
  const mirror = await columnOf(clients);
  await change("ana", clients, { do: "column.remove", id: mirror.id });
  await change("ana", jobs, { do: "column.remove", id: "client" });
  const res = await hq.call("POST", `/files/${clients}/database`, {
    as: "ana",
    body: { changes: [{ do: "column.restore", id: mirror.id }] },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /can no longer be brought back/);
});

test("how a page looks changes nothing in its cells, nor the columns of a database", async () => {
  const id = await make();
  await change("ana", id, {
    do: "column.add",
    column: { id: "note", name: "Note", type: "text" },
  });
  const [row] = await add("ana", id, [
    { title: "Roof", values: { note: "old" } },
  ]);
  const props = async (file) =>
    JSON.parse(
      (
        await hq.db.queryOne("SELECT props_json FROM hq_files WHERE id = ?", [
          file,
        ])
      ).props_json,
    );
  // Ben's screen still has the old cell when he makes the text small.
  const seen = await props(row.id);
  await edit("ana", id, [{ id: row.id, values: { note: "new" } }]);
  await post(
    "ben",
    `/${row.id}`,
    { props: { ...seen, smallText: true } },
    "PATCH",
  );
  assert.deepEqual(
    [(await props(row.id)).values.note, (await props(row.id)).smallText],
    ["new", true],
  );
  const { columns } = await props(id);
  await post(
    "ben",
    `/${id}`,
    { props: { columns: [], fullWidth: true } },
    "PATCH",
  );
  assert.deepEqual((await props(id)).columns, columns);
  assert.equal((await props(id)).fullWidth, true);
});

test("a file in a cell has a name only for those who may open it", async () => {
  const id = await make();
  await change("ana", id, {
    do: "column.add",
    column: { id: "docs", name: "Docs", type: "files" },
  });
  const page = async (more) =>
    (await post("ana", "", { kind: "page", ...more })).file.id;
  const [row] = await add("ana", id, [{ title: "Roof" }]);
  const docs = [
    await page({ title: "Layoffs", access: "private" }),
    await page({ title: "Handbook" }),
    await page({ title: "Sketch", parentId: row.id }),
  ];
  await edit("ana", id, [{ id: row.id, values: { docs } }]);
  assert.match(await markdown("ana", id), /Layoffs, Handbook, Sketch/);
  assert.match(await markdown("ben", id), /\| Handbook, Sketch \|/);
  await hq.server.files.databases.flush();
  const text = async () =>
    (
      await hq.db.queryOne("SELECT body FROM hq_file_text WHERE file_id = ?", [
        id,
      ])
    ).body;
  assert.doesNotMatch(await text(), /Layoffs/);
  assert.match(await text(), /Sketch/);
});

test("a private template gives nothing to someone who may not see it", async () => {
  const id = await make();
  const [template] = await add(
    "ana",
    id,
    [{ title: "Pay", icon: "x", values: {} }],
    { asTemplate: true },
  );
  await post("ana", `/${template.id}/people`, { access: "private" });
  const from = { template: template.id };
  const [mine] = await add("ana", id, [{ title: "a" }], from);
  const [theirs] = await add("ben", id, [{ title: "b" }], from);
  assert.deepEqual([mine.icon, theirs.icon], ["x", null]);
});

test("rows that are sent again after a break are made once", async () => {
  const id = await make();
  const body = { rows: [{ title: "Roof" }], key: "k1" };
  const [first] = (await post("ana", `/${id}/database/rows`, body)).files;
  const [again] = (await post("ana", `/${id}/database/rows`, body)).files;
  assert.equal(again.id, first.id);
  // The key of someone else is another one.
  const [other] = (await post("ben", `/${id}/database/rows`, body)).files;
  assert.notEqual(other.id, first.id);
  const copy = { ids: [first.id], key: "k2" };
  const copies = [
    await post("ana", `/${id}/database/duplicate`, copy),
    await post("ana", `/${id}/database/duplicate`, copy),
  ].map((r) => r.files[0].id);
  assert.equal(copies[0], copies[1]);
});

test("new rows go to the end and come back in the order they were sent", async () => {
  const id = await make();
  await add("ana", id, [{ title: "first" }]);
  const names = Array.from({ length: 40 }, (_, i) => `row ${i}`);
  const made = await add(
    "ana",
    id,
    names.map((title) => ({ title })),
  );
  assert.deepEqual(
    made.map((f) => f.title),
    names,
  );
  assert.deepEqual(
    made.map((f) => f.position),
    names.map((_, i) => made[0].position + i),
  );
});

test("rows get numbers that are never used twice", async () => {
  const id = await make();
  await add("ana", id, [{ title: "a" }, { title: "b" }]);
  await change("ana", id, {
    do: "column.add",
    column: { id: "no", name: "No", type: "counter", prefix: "JOB" },
  });
  await Promise.all([
    add("ana", id, [{ title: "c" }, { title: "d" }]),
    add("ben", id, [{ title: "e" }]),
  ]);
  const numbers = (
    await hq.db.queryAll(
      "SELECT props_json FROM hq_files WHERE parent_id = ?",
      [id],
    )
  ).map((r) => JSON.parse(r.props_json).number);
  assert.deepEqual(numbers.sort(), [1, 2, 3, 4, 5]);
  assert.match(await markdown("ana", id), /JOB-1/);
});

test("a template gives new rows its text and values, for whoever uses it", async () => {
  const id = await make();
  await change("ana", id, {
    do: "column.add",
    column: { id: "who", name: "Who", type: "person" },
  });
  const [template] = await add(
    "ana",
    id,
    [{ title: "Visit", values: { who: ["me"] } }],
    { asTemplate: true },
  );
  await hq.server.files.pages.replace("ana", template.id, {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: "Bring a ladder" }],
      },
    ],
  });
  const [row] = await add("ben", id, [{ title: "Smith" }], {
    template: template.id,
  });
  assert.deepEqual(row.props.values.who, ["ben"]);
  assert.match(await markdown("ben", row.id), /Bring a ladder/);
  // The template itself is no row.
  assert.doesNotMatch(await markdown("ben", id), /Visit/);
});

test("many rows are told in one message, a few one by one", async () => {
  const id = await make();
  told = [];
  await add(
    "ana",
    id,
    Array.from({ length: 30 }, (_, i) => ({ title: `${i}` })),
  );
  assert.deepEqual(told, [[id, true]]);
  told = [];
  const [row] = await add("ana", id, [{ title: "one" }]);
  assert.deepEqual(told, [[row.id, false]]);
});

test("copies sit below the first, and deleted rows can come back", async () => {
  const id = await make();
  const [a] = await add("ana", id, [{ title: "a" }, { title: "b" }]);
  const { files } = await post("ana", `/${id}/database/duplicate`, {
    ids: [a.id],
  });
  const order = async () => {
    const list = await markdown("ana", id);
    return list
      .split("\n")
      .slice(2)
      .map((l) => l.split("|")[1].trim())
      .join("");
  };
  assert.equal(await order(), "aab");
  await post("ana", `/${id}/database/trash`, { ids: [files[0].id, a.id] });
  assert.equal(await order(), "b");
  await post("ana", `/${id}/database/trash`, { ids: [a.id], back: true });
  assert.equal(await order(), "ab");
});

test("search finds what is in the rows, but not in private ones", async () => {
  const id = await make();
  const [, hidden] = await add("ana", id, [
    { title: "Chimney" },
    { title: "Bonus" },
  ]);
  await post("ana", `/${hidden.id}/people`, { access: "private" });
  await edit("ana", id, [{ id: hidden.id, title: "Bonus plan" }]);
  await hq.server.files.databases.flush();
  const hits = async (q) =>
    (await hq.call("GET", `/files/search?q=${q}`, { as: "ben" })).body.hits.map(
      (h) => h.fileId,
    );
  assert.ok((await hits("chimney")).includes(id));
  assert.deepEqual(await hits("bonus"), []);
  assert.doesNotMatch(await markdown("ben", id), /Bonus/);
});

test("agents read, add and change rows by the names people use", async () => {
  const id = await make();
  await change(
    "ana",
    id,
    { do: "column.add", column: price },
    { do: "column.add", column: stage },
  );
  const tools = Object.fromEntries(
    databaseTools({ databases: hq.server.files.databases }).map((t) => [
      t.name,
      t,
    ]),
  );
  const { rowIds } = await tools.add_rows.run(
    {
      databaseId: id,
      rows: [
        { Name: "Roof", Price: "1,200", Stage: "open" },
        { Name: "Paint", Price: "300", Stage: "Lost" },
      ],
    },
    "ben",
  );
  // "Lost" was no option yet.
  const { props } = await get("ana", id);
  assert.deepEqual(
    props.columns.find((c) => c.id === "stage").options.map((o) => o.name),
    ["Open", "Won", "Lost"],
  );

  await tools.change_rows.run(
    {
      databaseId: id,
      rows: [{ rowId: rowIds[1], values: { Stage: "Won", Price: "" } }],
    },
    "ben",
  );
  const read = await tools.read_database.run(
    { databaseId: id, where: [{ column: "Stage", is: "is", value: "Won" }] },
    "ben",
  );
  assert.equal(read.total, 1);
  assert.equal(read.rows[0].values.Name, "Paint");
  assert.equal(read.rows[0].values.Price, "");
  const ask = (where) =>
    tools.read_database.run({ databaseId: id, where: [where] }, "ben");
  // A question that is not finished would otherwise find every row.
  await assert.rejects(ask({ column: "Price", is: "more than" }), /Price/);
  await assert.rejects(
    ask({ column: "Price", is: "more than", value: "lots" }),
    /no "lots"/,
  );
  assert.equal(
    (await ask({ column: "Price", is: "at least", value: "1,200" })).total,
    1,
  );
  await assert.rejects(
    tools.change_rows.run(
      { databaseId: id, rows: [{ rowId: rowIds[0], values: { Colour: "x" } }] },
      "ben",
    ),
    /no column "Colour".*Price/,
  );
});
