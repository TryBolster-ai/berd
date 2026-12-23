import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { clearFiles, startServer } from "./helpers.mjs";

/* Who changed what in a database, and what was there before. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const done = async (method, path, as, body) => {
  const res = await hq.call(method, `/files${path}`, { as, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const price = { id: "price", name: "Price", type: "number" };
const jobs = async () => {
  const { file } = await done("POST", "", "ana", {
    kind: "database",
    title: "Jobs",
  });
  await done("POST", `/${file.id}/database`, "ana", {
    changes: [{ do: "column.add", column: price }],
  });
  const { files } = await done("POST", `/${file.id}/database/rows`, "ana", {
    rows: [{ title: "Roof", values: { price: 10 } }, { title: "Shed" }],
  });
  return { id: file.id, rows: files.map((f) => f.id) };
};
const edit = (as, id, ...rows) =>
  done("PATCH", `/${id}/database/rows`, as, { rows });
/** The newest first, without what a new database starts with. */
const events = async (id, as = "ana") =>
  (await done("GET", `/${id}/history`, as)).events.map(
    ({ kind, userId, fileId, title, detail }) => ({
      kind,
      userId,
      ...(fileId !== id && { row: title }),
      detail,
    }),
  );

test("a database remembers every change to a cell, with what was there", async () => {
  const { id, rows } = await jobs();
  await edit("ben", id, { id: rows[0], values: { price: 12 } });
  const changed = {
    kind: "cells",
    userId: "ben",
    detail: { cells: [{ column: "price", from: 10, to: 12 }] },
  };
  assert.deepEqual((await events(id))[0], { ...changed, row: "Roof" });
  // The page of the row says it too.
  assert.deepEqual((await events(rows[0]))[0], changed);
  // The same value again is no change.
  const before = (await events(id)).length;
  await edit("ben", id, { id: rows[0], values: { price: 12 } });
  assert.equal((await events(id)).length, before);
});

test("it remembers rows that came and went, and what happened to columns", async () => {
  const { id, rows } = await jobs();
  await done("POST", `/${id}/database/trash`, "ben", { ids: [rows[1]] });
  await done("POST", `/${id}/database`, "ana", {
    changes: [
      { do: "column.change", id: "price", set: { name: "Cost" } },
      { do: "column.type", id: "price", to: { type: "text" } },
      { do: "column.remove", id: "tags" },
      { do: "view.change", id: "first", set: { name: "Everything" } },
    ],
  });
  const [columns, trashed, ...rest] = await events(id);
  assert.deepEqual(columns, {
    kind: "columns",
    userId: "ana",
    detail: {
      columns: [
        { did: "renamed", from: "Price", to: "Cost" },
        { did: "type", name: "Cost", from: "number", to: "text" },
        { did: "removed", name: "Tags" },
      ],
    },
  });
  assert.deepEqual(trashed, {
    kind: "trashed",
    userId: "ben",
    row: "Shed",
    detail: {},
  });
  assert.deepEqual(
    rest.map((e) => [e.kind, e.row ?? null]).sort(),
    [
      ["columns", null],
      ["created", "Roof"],
      ["created", "Shed"],
      ["created", null],
    ].sort(),
  );
});

test("a relation is remembered where it was changed, on either side", async () => {
  const { id, rows } = await jobs();
  const other = await jobs();
  await done("POST", `/${id}/database`, "ana", {
    changes: [
      {
        do: "column.add",
        column: {
          id: "for",
          name: "For",
          type: "relation",
          databaseId: other.id,
        },
        both: "Jobs",
      },
    ],
  });
  await edit("ana", id, { id: rows[0], values: { for: [other.rows[0]] } });
  assert.deepEqual((await events(id))[0].detail, {
    cells: [{ column: "for", from: null, to: [other.rows[0]] }],
  });
  const { columns } = (await done("GET", `/${other.id}`, "ana")).file.props;
  const mirror = columns.find((c) => c.name === "Jobs").id;
  await edit("ana", other.id, {
    id: other.rows[0],
    values: { [mirror]: null },
  });
  assert.deepEqual((await events(id))[0].detail, {
    cells: [{ column: "for", from: [other.rows[0]], to: null }],
  });
});

test("nobody hears of a row that is not for them", async () => {
  const { id, rows } = await jobs();
  await done("POST", `/${rows[0]}/people`, "ana", { access: "private" });
  await edit("ana", id, { id: rows[0], values: { price: 1 } });
  const seen = JSON.stringify(await events(id, "ben"));
  assert.doesNotMatch(seen, /Roof/);
  assert.match(seen, /Shed/);
  assert.match(JSON.stringify(await events(id, "ana")), /Roof/);
});

test("a paste over many rows is remembered row by row", async () => {
  const { id } = await jobs();
  const { files } = await done("POST", `/${id}/database/rows`, "ana", {
    rows: Array.from({ length: 600 }, (_, i) => ({ title: `Job ${i}` })),
  });
  await edit(
    "ben",
    id,
    ...files.map((f, i) => ({ id: f.id, values: { price: i } })),
  );
  const { n } = await hq.db.queryOne(
    "SELECT COUNT(*) AS n FROM hq_file_events WHERE kind = 'cells' AND file_id IN (SELECT id FROM hq_files WHERE parent_id = ?)",
    [id],
  );
  assert.equal(Number(n), 600);
  // The list has the last of them.
  assert.equal((await events(id)).length, 500);
});
