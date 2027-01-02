import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createScriptRuns } from "../databases/scriptRuns.mjs";
import { createScriptStore } from "../databases/scripts.mjs";
import { splitStatements } from "../shared/databases/statements.mjs";
import { startServer } from "./helpers.mjs";

let hq;
let dir;
let file;
before(async () => {
  hq = await startServer();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-scripts-"));
  file = path.join(dir, "shop.db");
  const shop = new DatabaseSync(file);
  shop.exec("CREATE TABLE jobs (id INTEGER PRIMARY KEY, name TEXT)");
  shop.close();
});
after(async () => {
  await hq.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const call = (method, route, as, body) =>
  hq.call(method, `/databases${route}`, { as, body });

const addDatabase = async (more = {}) =>
  (
    await call("POST", "", "ana", {
      name: "shop",
      engine: "sqlite",
      config: { filePath: file },
      visibility: "company",
      ...more,
    })
  ).body.database.id;

const addScript = async (db, body, as = "ana") =>
  (await call("POST", `/${db}/scripts`, as, { body })).body.script;

/** Runs a script and gives every line the server sends, or its answer when it refuses. */
async function run(db, id, body = {}, as = "ana") {
  const res = await fetch(`${hq.base}/databases/${db}/scripts/${id}/run`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (res.status !== 200) return { status: res.status, ...JSON.parse(text) };
  const lines = text.trim().split("\n").map(JSON.parse);
  return { status: 200, lines, over: lines.at(-1).over };
}

test("each statement is told when it begins and how it ended", async () => {
  const db = await addDatabase();
  const body = [
    "-- two jobs",
    "INSERT INTO jobs (name) VALUES ('Kitchen'), ('Deck');",
    "SELECT name FROM jobs ORDER BY id;",
    "SELECT name FROM jobs WHERE 0;",
  ].join("\n");
  const script = await addScript(db, body);
  const { lines, over } = await run(db, script.id);

  assert.deepEqual(
    lines[0].statements.map((s) => [s.line, s.status]),
    [
      [2, "waiting"],
      [3, "waiting"],
      [4, "waiting"],
    ],
  );
  assert.deepEqual(
    lines.slice(1, -1).map((l) => l.begins ?? [l.ends]),
    [0, [0], 1, [1], 2, [2]],
  );
  const [insert, select, none] = lines.filter((l) => "ends" in l);
  assert.equal(insert.affectedRows, 2);
  assert.equal(insert.columns, undefined);
  assert.deepEqual(select.rows, [{ name: "Kitchen" }, { name: "Deck" }]);
  // A table without rows is still a table.
  assert.deepEqual([none.columns, none.rows], [["name"], []]);
  assert.equal(over.status, "done");

  // Later, on another computer, it says the same. Only the rows are gone.
  const later = (await call("GET", `/${db}/scripts/${script.id}`, "ana")).body
    .script;
  assert.deepEqual(
    [later.lastRun.status, later.lastRun.done, later.lastRun.total],
    ["done", 3, 3],
  );
  assert.deepEqual(
    later.statements.map((s) => [s.line, s.status, s.rowCount]),
    [
      // It changed rows, and answered with none.
      [2, "done", undefined],
      [3, "done", 2],
      [4, "done", 0],
    ],
  );
  const kept = await hq.db.queryAll("SELECT * FROM hq_database_runs");
  assert.doesNotMatch(JSON.stringify(kept), /Kitchen/);

  // The places are of the text that ran.
  await call("PATCH", `/${db}/scripts/${script.id}`, "ana", {
    body: `SELECT 1;\n${body}`,
  });
  const changed = await call("GET", `/${db}/scripts/${script.id}`, "ana");
  assert.deepEqual(changed.body.script.statements, []);
  assert.equal(changed.body.script.lastRun.status, "done");
});

test("it stops at the first statement that fails, and says what stays", async () => {
  const db = await addDatabase();
  const script = await addScript(
    db,
    "INSERT INTO jobs (name) VALUES ('Fence');\n\nSELECT * FROM nowhere;\nDELETE FROM jobs WHERE 1;",
  );
  const { lines, over } = await run(db, script.id);
  assert.equal(over.status, "failed");
  assert.match(over.error, /no such table: nowhere/);
  assert.deepEqual([over.done, over.total], [1, 3]);
  assert.ok(!lines.some((l) => l.begins === 2));

  const check = await addScript(
    db,
    "SELECT COUNT(*) AS n FROM jobs WHERE name = 'Fence'",
  );
  const counted = (await run(db, check.id)).lines.find((l) => l.rows);
  assert.deepEqual(counted.rows, [{ n: 1 }]);

  // With BEGIN around it, the database undoes it, and HQ says from which line.
  const whole = await addScript(
    db,
    "SELECT 1;\nBEGIN;\nDELETE FROM jobs WHERE 1;\nSELECT * FROM nowhere;\nCOMMIT;",
  );
  const undone = await run(db, whole.id);
  assert.equal(undone.over.undoneFrom, 2);
  const still = (await run(db, check.id)).lines.find((l) => l.rows);
  assert.deepEqual(still.rows, [{ n: 1 }]);
});

test("what deletes is confirmed first, with the lines it is on", async () => {
  const db = await addDatabase();
  const script = await addScript(
    db,
    "SELECT 1;\nALTER TABLE jobs DROP COLUMN gone;\nDELETE FROM jobs;",
  );
  const asked = await run(db, script.id);
  assert.equal(asked.status, 409);
  assert.equal(asked.requiresConfirmation, true);
  assert.deepEqual(asked.lines, [2, 3]);
  assert.equal(
    (await call("GET", `/${db}/scripts/${script.id}`, "ana")).body.script
      .lastRun,
    null,
  );
  assert.equal(
    (await run(db, script.id, { confirmed: true })).over.status,
    "failed",
  );
  const empty = await run(db, script.id, { body: "-- nothing" });
  assert.equal(empty.status, 400);
});

test("a script is only for who made it, and a viewer may only read", async () => {
  const db = await addDatabase({
    visibility: "private",
    members: [{ personId: "ben", role: "viewer" }],
  });
  const mine = await addScript(db, "SELECT 1");
  const second = await addScript(db, "");
  assert.deepEqual([mine.name, second.name], ["Script 1", "Script 2"]);
  for (const [method, route, body] of [
    ["GET", ""],
    ["PATCH", "", { name: "x" }],
    ["DELETE", ""],
    ["POST", "/run", {}],
  ])
    assert.equal(
      (await call(method, `/${db}/scripts/${mine.id}${route}`, "ben", body))
        .status,
      404,
    );
  // Not through another database, nor by bringing it "back".
  const other = await addDatabase();
  assert.equal(
    (await call("GET", `/${other}/scripts/${mine.id}`, "ana")).status,
    404,
  );
  assert.equal(
    (await call("POST", `/${db}/scripts`, "ben", { id: mine.id })).status,
    409,
  );

  const his = await addScript(
    db,
    "INSERT INTO jobs (name) VALUES ('x')",
    "ben",
  );
  assert.equal((await run(db, his.id, {}, "ben")).status, 403);
  assert.equal(
    (await run(db, his.id, { body: "SELECT 1" }, "ben")).over.status,
    "done",
  );
  const listed = async (as) =>
    (await call("GET", "/scripts", as)).body.scripts
      .filter((s) => s.databaseId === db)
      .map((s) => s.id);
  assert.deepEqual(await listed("ana"), [mine.id, second.id]);
  assert.deepEqual(await listed("ben"), [his.id]);
  assert.equal((await call("GET", `/${db}/runs`, "ana")).body.runs.length, 0);

  // Who loses the database loses what they kept with it.
  await call("PATCH", `/${db}`, "ana", { members: [] });
  assert.deepEqual(await listed("ben"), []);
});

test("a deleted script comes back with its runs, and a removed database takes all", async () => {
  const db = await addDatabase();
  const script = await addScript(db, "SELECT 1");
  await call("PATCH", `/${db}/scripts/${script.id}`, "ana", {
    name: " Daily ",
  });
  await run(db, script.id);
  await addScript(db, "SELECT 2");
  const gone = await call("DELETE", `/${db}/scripts/${script.id}`, "ana");
  assert.deepEqual(
    [gone.body.script.name, gone.body.script.body],
    ["Daily", "SELECT 1"],
  );
  assert.equal(
    (await call("GET", `/${db}/scripts/${script.id}`, "ana")).status,
    404,
  );
  const [left] = (await call("GET", `/${db}/runs`, "ana")).body.runs;
  assert.deepEqual([left.scriptName, left.status], ["Daily", "done"]);

  const back = await call("POST", `/${db}/scripts`, "ana", gone.body.script);
  assert.equal(back.body.script.id, script.id);
  const inOrder = (await call("GET", "/scripts", "ana")).body.scripts
    .filter((s) => s.databaseId === db)
    .map((s) => s.name);
  assert.deepEqual(inOrder, ["Daily", "Script 1"]);
  assert.equal(back.body.script.lastRun.status, "done");

  await call("DELETE", `/${db}`, "ana");
  for (const table of ["hq_database_scripts", "hq_database_runs"])
    assert.deepEqual(
      await hq.db.queryAll(`SELECT id FROM ${table} WHERE database_id = ?`, [
        db,
      ]),
      [],
    );
});

test("one script runs once at a time, and a run that was cut off is not running for good", async () => {
  const db = await addDatabase();
  const script = await addScript(db, "SELECT 1");
  const other = await addScript(db, "SELECT 2");
  const scripts = createScriptStore(hq.db);
  const own = { ...script, body: "SELECT 1" };
  const begin = () =>
    scripts.begin({ script: own, personId: "ana", statements: [{}] });
  const begun = await Promise.all([begin(), begin()]);
  assert.equal(begun.filter(Boolean).length, 1);

  assert.equal((await run(db, script.id)).status, 409);
  assert.equal((await run(db, other.id)).over.status, "done");
  assert.equal(
    (await call("DELETE", `/${db}/scripts/${script.id}`, "ana")).status,
    409,
  );

  // Its server is gone.
  await hq.db.exec(
    "UPDATE hq_database_scripts SET running_seen = '2020-01-01' WHERE id = ?",
    [script.id],
  );
  const { lastRun } = (await call("GET", `/${db}/scripts/${script.id}`, "ana"))
    .body.script;
  assert.equal(lastRun.status, "lost");
  assert.equal((await run(db, script.id)).over.status, "done");
});

test("a run goes on without its page, and ends at a statement when HQ does", async () => {
  const db = await addDatabase();
  const body = "SELECT 1;\nSELECT 2;\nSELECT 3;";
  const script = { ...(await addScript(db, body)), body };
  const scripts = createScriptStore(hq.db);
  const begin = (runs) =>
    runs.begin({
      db: { engine: "sqlite", config: { filePath: file } },
      script,
      personId: "ana",
      statements: splitStatements("sqlite", body),
    });
  const secrets = { read: async () => ({}) };

  const runs = createScriptRuns({ scripts, secrets });
  await (await begin(runs))(() => {
    throw new Error("the page is closed");
  });
  assert.equal((await scripts.get(script.id, "ana")).lastRun.status, "done");

  const follow = await begin(runs);
  let stopping;
  await follow((line) => {
    if (line.begins === 1) stopping = runs.stop();
  });
  await stopping;
  const { lastRun, statements } = await scripts.get(script.id, "ana");
  assert.equal(lastRun.status, "stopped");
  assert.match(lastRun.error, /stopped before line 3/);
  assert.deepEqual(
    statements.map((s) => s.status),
    ["done", "done", "waiting"],
  );
});

test("a database that does not answer is a run that failed before it began", async () => {
  const db = await addDatabase({
    config: { filePath: path.join(dir, "no", "such", "folder.db") },
  });
  const script = await addScript(db, "SELECT 1");
  const { over, lines } = await run(db, script.id);
  assert.equal(over.status, "failed");
  assert.match(over.error, /could not connect/);
  assert.equal(over.done, 0);
  assert.ok(!lines.some((l) => "begins" in l));
});

test("apps without scripts still get the last table, and the line of a mistake", async () => {
  const db = await addDatabase();
  const ok = await call("POST", `/${db}/query`, "ana", {
    script: "SELECT 7 AS n;\nINSERT INTO jobs (name) VALUES ('Shed');",
  });
  assert.deepEqual(ok.body.rows, [{ n: 7 }]);
  assert.equal(ok.body.affectedRows, 1);
  const bad = await call("POST", `/${db}/query`, "ana", {
    script: "SELECT 1;\n\nSELECT * FROM nowhere;",
  });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /^Line 3: no such table/);
});
