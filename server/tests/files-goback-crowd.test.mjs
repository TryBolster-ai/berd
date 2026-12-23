import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { propsOf } from "../files/database/load.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* Three people change two databases that are linked, all at the same moment, and put them
   back while others go on. Whatever happened in which order, both can go back to what
   they were at the start, and nobody hears that HQ is out of order.

   On SQLite one thing happens after the other. It is Postgres that this is about. */

const PEOPLE = ["ana", "ben", "cleo"];
const RUNS = 3;
const WAVES = 12;
const AT_ONCE = 8;

let hq;
before(async () => {
  hq = await startServer();
  await hq.join("cleo");
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const ask = async (method, path, as, body) => {
  const res = await hq.call(method, `/files${path}`, { as, body });
  // Someone else can have been first. That is for people to read, and no accident.
  assert.ok(res.status < 500, `${method} ${path}: ${JSON.stringify(res)}`);
  return res;
};
const done = async (...args) => {
  const res = await ask(...args);
  assert.equal(res.status, 200, `${args.join(" ")}: ${JSON.stringify(res)}`);
  return res.body;
};
const make = async (kind, title) =>
  (await done("POST", "", "ana", { kind, title, access: "public" })).file.id;
const change = (as, id, ...changes) =>
  ask("POST", `/${id}/database`, as, { changes });
const edit = (as, id, row, values) =>
  ask("PATCH", `/${id}/database/rows`, as, { rows: [{ id: row, values }] });
const newest = async (id) =>
  (await done("GET", `/${id}/history`, "ana")).events[0].id;
const goBack = async (as, id, eventId) => {
  const look = await ask("POST", `/${id}/database/before`, as, { eventId });
  const { isEmpty, state } = look.body;
  if (look.status !== 200 || isEmpty) return;
  await ask("POST", `/${id}/database/back`, as, { eventId, state });
};

/** An entry to go back to before, of something that says nothing else. */
const mark = async (id) => {
  const set = { name: "Mark" };
  await change("ana", id, { do: "column.change", id: "title", set });
  return newest(id);
};

/** All that is stored of a database that people can see. */
const picture = async (id) => {
  const read = (where) =>
    hq.db.queryAll(`SELECT * FROM hq_files WHERE ${where} ORDER BY id`, [id]);
  const [file] = await read("id = ?");
  const { columns, views } = propsOf(file);
  const rows = await read("parent_id = ? AND trashed_at IS NULL");
  return {
    columns,
    views,
    rows: rows.map(({ id: rowId, title, icon, position, props_json }) => {
      const { values = {} } = JSON.parse(props_json ?? "{}");
      const shown = columns.filter((c) => values[c.id] !== undefined);
      return {
        rowId,
        title,
        icon,
        position,
        values: shown.map((c) => [c.id, values[c.id]]),
      };
    }),
  };
};

const setUp = async () => {
  const jobs = await make("database", "Jobs");
  const clients = await make("database", "Clients");
  const folder = await make("folder", "Old");
  const add = async (id, count) =>
    (
      await done("POST", `/${id}/database/rows`, "ana", {
        rows: Array.from({ length: count }, (_, i) => ({ title: `Row ${i}` })),
      })
    ).files.map((f) => f.id);
  const [rows, others] = [await add(jobs, 6), await add(clients, 4)];
  const link = {
    id: "for",
    type: "relation",
    name: "For",
    databaseId: clients,
  };
  await change(
    "ana",
    jobs,
    { do: "column.add", column: { id: "note", name: "Note", type: "text" } },
    { do: "column.add", column: link, both: "Jobs" },
  );
  for (const [i, row] of rows.entries())
    await edit("ana", jobs, row, { note: `n${i}`, for: [others[i % 4]] });
  const { file } = await done("GET", `/${clients}`, "ana");
  const back = file.props.columns.find((c) => c.mirrorOf).id;
  return { jobs, clients, folder, rows, others, back };
};

const upTo = (n) => Math.floor(Math.random() * n);
const one = (list) => list[upTo(list.length)];

const deedsIn = ({ jobs, clients, folder, rows, others, back }) => [
  (as) => edit(as, jobs, one(rows), { note: `x${upTo(100)}` }),
  (as) => edit(as, jobs, one(rows), { for: [one(others)] }),
  (as) => edit(as, clients, one(others), { [back]: [one(rows)] }),
  (as) => ask("PATCH", `/${one(rows)}`, as, { title: `t${upTo(100)}` }),
  (as) =>
    ask("PATCH", `/${one(rows)}`, as, {
      parentId: one([folder, jobs, clients]),
    }),
  (as) => ask("POST", `/${one(rows)}/trash`, as),
  (as) => ask("POST", `/${one(rows)}/untrash`, as),
  (as) =>
    ask("POST", `/${jobs}/database/rows`, as, { rows: [{ title: "New" }] }),
  (as) =>
    change(as, jobs, {
      do: "column.type",
      id: "note",
      to: { type: one(["text", "select", "multi"]) },
    }),
  (as) => change(as, jobs, { do: "column.remove", id: "for" }),
  (as) => change(as, jobs, { do: "column.restore", id: "for" }),
  (as) => change(as, clients, { do: "column.remove", id: back }),
  async (as) => {
    const id = one([jobs, clients]);
    const { events } = await done("GET", `/${id}/history`, as);
    const some = events.filter((e) => e.canGoBack).slice(0, 8);
    await goBack(as, id, one(some).id);
  },
];

for (let run = 1; run <= RUNS; run += 1)
  test(`both go back to the start after a crowd was in them, run ${run}`, async () => {
    const place = await setUp();
    const both = [place.jobs, place.clients];
    const start = await Promise.all(both.map(picture));
    const marks = [await mark(both[0]), await mark(both[1])];
    const deeds = deedsIn(place);
    for (let wave = 0; wave < WAVES; wave += 1)
      await Promise.all(
        Array.from({ length: AT_ONCE }, (_, i) =>
          one(deeds)(PEOPLE[i % PEOPLE.length]),
        ),
      );
    // Twice, as a row can only go back to one of them when it has left the other.
    for (const i of [0, 1, 0, 1]) await goBack("ana", both[i], marks[i]);
    assert.deepEqual(await Promise.all(both.map(picture)), start);
  });

test("a row comes back as it was when it left, whatever happened to it elsewhere", async () => {
  const { jobs, folder, rows } = await setUp();
  const start = await picture(jobs);
  const eventId = await mark(jobs);
  await ask("PATCH", `/${rows[0]}`, "ana", { parentId: folder });
  await ask("PATCH", `/${rows[0]}`, "ben", { title: "Renamed", icon: "x" });
  await done("POST", `/${rows[0]}/trash`, "ben");
  await goBack("ana", jobs, eventId);
  assert.deepEqual(await picture(jobs), start);
});
