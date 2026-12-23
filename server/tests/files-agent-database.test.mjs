import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";
import { standInModel } from "./standInModel.mjs";

/* The agent beside an open database: what it sees, what it changes and what taking
   that back leaves alone. */

let model;
let hq;
before(async () => {
  model = standInModel();
  hq = await startServer();
});
beforeEach(() => model.forget());
after(async () => {
  model.leave();
  await hq.close();
});

const files = (method, path, as, body) =>
  hq.call(method, `/files${path}`, { as, body });
const done = async (...args) => {
  const res = await files(...args);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const stage = {
  id: "stage",
  name: "Stage",
  type: "select",
  options: [
    { id: "o1", name: "Open", color: "blue" },
    { id: "o2", name: "Won", color: "green" },
  ],
};
const price = { id: "price", name: "Price", type: "number" };
const rowsOf = (id, as, rows) =>
  done("POST", `/${id}/database/rows`, as, { rows });
/** A database with two jobs. */
const jobs = async () => {
  const { file } = await done("POST", "", "ana", {
    kind: "database",
    title: "Jobs",
  });
  await done("POST", `/${file.id}/database`, "ana", {
    changes: [
      { do: "column.remove", id: "tags" },
      { do: "column.add", column: stage },
      { do: "column.add", column: price },
    ],
  });
  const { files: rows } = await rowsOf(file.id, "ana", [
    { title: "Roof", values: { stage: "o1", price: 10 } },
    { title: "Shed", values: { stage: "o1", price: 20 } },
  ]);
  return { id: file.id, rows: rows.map((r) => r.id) };
};
const table = async (id, as = "ana") =>
  (await done("GET", `/${id}/markdown`, as)).markdown.split("\n").slice(2);
const columns = async (id) =>
  (await done("GET", `/${id}`, "ana")).file.props.columns;
const answerWith = (...steps) =>
  `<reply>Done</reply>\n<operations>\n${JSON.stringify(steps)}\n</operations>`;
const ask = async (as, id, message = "Change it") => {
  await done("POST", `/${id}/agent`, as, { message });
  await hq.server.files.chats.idle();
  return (await done("GET", `/${id}/agent`, as)).messages.at(-1);
};
const undo = (id, message) =>
  done("POST", `/${id}/agent/${message.id}/undo`, "ana");

test("it changes, adds and removes rows, and one click takes all of that back", async () => {
  const { id } = await jobs();
  model.answers = [
    answerWith(
      {
        do: "changeRows",
        rows: [{ row: 1, set: { Stage: "Won", Price: 12 } }],
      },
      { do: "addRows", rows: [{ Name: "Barn", Stage: "Lost" }] },
      { do: "removeRows", rows: [2] },
    ),
  ];
  const answer = await ask("ana", id);
  assert.equal(answer.text, "Done");
  // Nothing is left for the browser to carry out.
  assert.equal(answer.operations ?? null, null);
  assert.deepEqual(await table(id), [
    "| Roof | Won | 12 |",
    "| Barn | Lost |  |",
  ]);
  const sent = JSON.stringify(model.requests[0]);
  assert.match(sent, /\| 2 \| Shed \| Open \| 20 \|/);
  assert.match(sent, /Stage \(select: Open, Won\)/);

  assert.equal(answer.canUndo, true);
  await undo(id, answer);
  assert.deepEqual(await table(id), [
    "| Roof | Open | 10 |",
    "| Shed | Open | 20 |",
  ]);
  const { options } = (await columns(id)).find((c) => c.id === "stage");
  assert.deepEqual(
    options.map((o) => o.name),
    ["Open", "Won"],
  );
});

test("taking it back keeps what others changed since", async () => {
  const { id, rows } = await jobs();
  model.answers = [
    answerWith({
      do: "changeRows",
      rows: [
        { row: 1, set: { Price: 1, Stage: "Later" } },
        { row: 2, set: { Price: 2 } },
      ],
    }),
  ];
  const answer = await ask("ana", id);
  const later = (await columns(id))
    .find((c) => c.id === "stage")
    .options.at(-1);
  await done("PATCH", `/${id}/database/rows`, "ben", {
    rows: [{ id: rows[1], values: { price: 77, stage: later.id } }],
  });
  await undo(id, answer);
  // Ben uses the option the agent made, so it stays too.
  assert.deepEqual(await table(id), [
    "| Roof | Open | 10 |",
    "| Shed | Later | 77 |",
  ]);
});

test("it adds and renames columns", async () => {
  const { id } = await jobs();
  model.answers = [
    answerWith(
      {
        do: "addColumn",
        name: "Priority",
        type: "select",
        options: ["High", "Low"],
      },
      { do: "renameColumn", column: "Price", name: "Cost" },
      { do: "changeRows", rows: [{ row: 2, set: { Priority: "High" } }] },
    ),
  ];
  const answer = await ask("ana", id);
  assert.deepEqual(
    (await columns(id)).map((c) => c.name),
    ["Name", "Stage", "Cost", "Priority"],
  );
  assert.equal((await table(id))[1], "| Shed | Open | 20 | High |");
  await undo(id, answer);
  assert.deepEqual(
    (await columns(id)).map((c) => c.name),
    ["Name", "Stage", "Price"],
  );
});

test("a step that cannot be done leaves nothing behind, and it tries again", async () => {
  const { id } = await jobs();
  const wrong = answerWith(
    { do: "addRows", rows: [{ Name: "Barn" }] },
    { do: "changeRows", rows: [{ row: 1, set: { Price: "a lot" } }] },
  );
  model.answers = [
    wrong,
    async () => {
      assert.equal((await table(id)).length, 2);
      return answerWith({ do: "removeRows", rows: [9] });
    },
    answerWith({ do: "addRows", rows: [{ Name: "Barn" }] }),
  ];
  await ask("ana", id);
  assert.match(JSON.stringify(model.requests[1]), /a lot.*does not fit/);
  assert.match(JSON.stringify(model.requests[2]), /There is no row 9/);
  assert.equal((await table(id)).length, 3);
});

test("it sees and changes only what the person asking can", async () => {
  const { id, rows } = await jobs();
  await done("POST", `/${rows[1]}/people`, "ana", { access: "private" });
  model.answers = [
    answerWith({ do: "changeRows", rows: [{ row: 1, set: { Price: 3 } }] }),
  ];
  await ask("ben", id);
  assert.doesNotMatch(JSON.stringify(model.requests[0]), /Shed/);
  assert.deepEqual(await table(id), [
    "| Roof | Open | 3 |",
    "| Shed | Open | 20 |",
  ]);
  // Ana gets her own row too, which search leaves out for everyone.
  model.answers = ["<reply>Two</reply>"];
  await ask("ana", id, "How many are there?");
  assert.match(JSON.stringify(model.requests[1]), /Shed/);
});
