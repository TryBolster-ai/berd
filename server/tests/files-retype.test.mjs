import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

/* A column that gets another type does so in every row, also in those that the person who
   does it cannot see or may not change. A cell of a choice keeps the id of its option, and
   such a row used to show that id once the column was a text. */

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
const change = (as, id, ...changes) =>
  done("POST", `/${id}/database`, as, { changes });
const toType = (as, id, type) =>
  change(as, id, { do: "column.type", id: "note", to: { type } });
const add = async (as, id, ...rows) =>
  (await done("POST", `/${id}/database/rows`, as, { rows })).files.map(
    (f) => f.id,
  );
const share = (id, access, people) =>
  done("POST", `/${id}/people`, "ana", { access, people });
const props = async (id, as = "ana") =>
  (await done("GET", `/${id}`, as)).file.props;
const noteOf = async (id) => (await props(id)).values?.note ?? null;
const newest = async (id) =>
  (await done("GET", `/${id}/history`, "ben")).events[0];
const goBack = async (as, id, eventId) => {
  const said = await done("POST", `/${id}/database/before`, as, { eventId });
  await done("POST", `/${id}/database/back`, as, {
    eventId,
    state: said.state,
  });
  return said;
};

/** Three jobs with the same note. Ben cannot see the second, and only look at the third. */
const jobs = async (type = "text") => {
  const input = { kind: "database", title: "Jobs", access: "public" };
  const { id } = (await done("POST", "", "ana", input)).file;
  const column = { id: "note", name: "Note", type };
  await change("ana", id, {
    do: "column.add",
    column: { ...column, type: "text" },
  });
  const rows = await add(
    "ana",
    id,
    ...["Roof", "Shed", "Barn"].map((title) => ({
      title,
      values: { note: "Soon" },
    })),
  );
  await share(rows[1], "private");
  await share(rows[2], "private", { ben: "viewer" });
  if (type !== "text") await toType("ana", id, type);
  return { id, rows };
};

test("put back, a text says its words again in rows that are not theirs", async () => {
  const { id, rows } = await jobs();
  await toType("ana", id, "select");
  const said = await goBack("ben", id, (await newest(id)).id);
  assert.equal(said.stays.readOnly, 1, "the hidden one is not counted");
  for (const row of rows) assert.equal(await noteOf(row), "Soon");
});

test("also when the column was deleted in the meantime", async () => {
  const { id, rows } = await jobs();
  await toType("ana", id, "select");
  const { id: eventId } = await newest(id);
  await change("ana", id, { do: "column.remove", id: "note" });
  await goBack("ben", id, eventId);
  for (const row of rows) assert.equal(await noteOf(row), "Soon");
});

test("whatever else such a row says stays", async () => {
  const { id, rows } = await jobs();
  await toType("ana", id, "select");
  const { id: eventId } = await newest(id);
  await done("PATCH", `/${rows[1]}`, "ana", { title: "Secret shed" });
  await goBack("ben", id, eventId);
  const { file } = await done("GET", `/${rows[1]}`, "ana");
  assert.equal(file.title, "Secret shed");
  assert.equal(file.props.values.note, "Soon");
});

test("a row that came since keeps its words, in the trash and where it is hidden", async () => {
  const { id } = await jobs();
  await toType("ana", id, "select");
  const { id: eventId } = await newest(id);
  const { options } = (await props(id)).columns.find((c) => c.id === "note");
  const values = { note: options[0].id };
  const [open, hidden] = await add(
    "ana",
    id,
    { title: "Garage", values },
    { title: "Vault", values },
  );
  await share(hidden, "private");
  await goBack("ben", id, eventId);
  await done("POST", `/${open}/untrash`, "ben");
  assert.equal(await noteOf(open), "Soon");
  assert.equal(await noteOf(hidden), "Soon");
});

test("someone who changes the type does it for hidden rows, and hears nothing", async () => {
  const { id, rows } = await jobs("select");
  const { files, leftOut } = await toType("ben", id, "text");
  assert.deepEqual(leftOut, { names: 0, rows: 0 });
  assert.ok(!files.some((f) => f.id === rows[1]));
  for (const row of rows) assert.equal(await noteOf(row), "Soon");
});

test("a row in the trash says its words when it is taken out again", async () => {
  const { id, rows } = await jobs("select");
  const option = await noteOf(rows[0]);
  await done("POST", `/${rows[0]}/trash`, "ana");
  const column = (await props(id)).columns.find((c) => c.id === "note");
  await toType("ana", id, "text");
  await done("POST", `/${rows[0]}/untrash`, "ana");
  assert.equal(await noteOf(rows[0]), "Soon");
  await done("POST", `/${rows[0]}/trash`, "ana");
  await change("ana", id, { do: "column.put", column });
  await done("POST", `/${rows[0]}/untrash`, "ana");
  assert.equal(await noteOf(rows[0]), option);
});

test("taking the new type back does so in rows that are not theirs", async () => {
  const { id, rows } = await jobs("select");
  const column = (await props(id)).columns.find((c) => c.id === "note");
  const option = await noteOf(rows[0]);
  await toType("ben", id, "text");
  await change("ben", id, { do: "column.put", column });
  assert.equal(await noteOf(rows[1]), option, "that they do not see");
  assert.equal(await noteOf(rows[2]), option, "that they only look at");
});

test("a hidden row whose words are no option keeps them, unseen", async () => {
  const { id, rows } = await jobs();
  await done("PATCH", `/${id}/database/rows`, "ana", {
    rows: [{ id: rows[1], values: { note: "Sell the company" } }],
  });
  const { leftOut } = await toType("ben", id, "select");
  assert.deepEqual(leftOut, { names: 0, rows: 0 });
  const { columns } = await props(id, "ben");
  assert.doesNotMatch(JSON.stringify(columns), /Sell/);
  await toType("ben", id, "text");
  assert.equal(await noteOf(rows[1]), "Sell the company");
});
