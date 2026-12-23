import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";

/* The company brain writes to git, which is not to be the one of this computer. Read
   when the server is loaded. */
const brains = fs.mkdtempSync(path.join(os.tmpdir(), "hq-brains-"));
process.env.BOLSTER_HQ_DATA_DIR = brains;
const { clearFiles, startServer } = await import("./helpers.mjs");

/* Ways around who may see and change a file that do not go through its front door:
   moving, copying, the trash, search, databases, live events and what agents are
   told. Ana is an admin, Ben, Cleo and Dev are not. */

let hq;
before(async () => {
  hq = await startServer();
  await hq.join("cleo");
  await hq.join("dev");
});
after(async () => {
  await hq.close();
  fs.rmSync(brains, { recursive: true, force: true });
});
beforeEach(() => clearFiles(hq.db));

const files = (method, path, as, body) =>
  hq.call(method, `/files${path}`, { as, body });
const done = async (...args) => {
  const res = await files(...args);
  assert.equal(res.status, 200, `${args[0]} ${args[1]}: ${res.body?.error}`);
  return res.body;
};
const status = async (...args) => (await files(...args)).status;
const create = async (as, input) =>
  (await done("POST", "", as, { kind: "page", ...input })).file;
const folder = (as, input) => create(as, { kind: "folder", ...input });
const share = (as, id, change) => done("POST", `/${id}/people`, as, change);
const seen = async (who) =>
  (await done("GET", "", who)).files.map((f) => f.title).sort();
const roleOf = async (who, id) =>
  (await files("GET", `/${id}`, who)).body.file?.role ?? null;
const found = async (who, q) => (await done("GET", `/search?q=${q}`, who)).hits;

/* Moving. */

test("moving someone's file into one's own folder does not make it one's own", async () => {
  const page = await create("cleo", { title: "Plan" });
  const own = await folder("ben", { title: "Ben's" });
  await done("PATCH", `/${page.id}`, "ben", { parentId: own.id });
  assert.equal(await roleOf("ben", page.id), "editor");
  assert.equal(
    await status("POST", `/${page.id}/people`, "ben", { access: "private" }),
    403,
  );
  await done("POST", `/${page.id}/trash`, "ben");
  assert.equal(await status("DELETE", `/${page.id}`, "ben"), 403);
  await done("POST", `/${page.id}/untrash`, "ben");
  // Nor can it be hidden by closing the folder around it.
  await share("ben", own.id, { access: "private" });
  assert.equal(await roleOf("dev", page.id), "editor");
  assert.equal(await roleOf("cleo", page.id), "owner");
});

test("a file moved between folders for the same people keeps those people", async () => {
  const people = { ben: "editor", dev: "viewer" };
  const shut = { access: "private" };
  const [from, to] = [
    await folder("cleo", { title: "A", ...shut }),
    await folder("dev", { title: "B", ...shut }),
  ];
  await share("cleo", from.id, { people });
  await share("dev", to.id, { people: { ben: "editor", cleo: "editor" } });
  const page = await create("cleo", { title: "Plan", parentId: from.id });
  // Dev could only look at it, and owns the folder it would go to.
  assert.equal(
    await status("PATCH", `/${page.id}`, "ben", { parentId: to.id }),
    403,
  );
});

/* Copies. */

test("a copy is for no one who could not open the first one", async () => {
  const team = await folder("cleo", { title: "Team", access: "private" });
  await share("cleo", team.id, { people: { ben: "editor", dev: "editor" } });
  // In the folder, but only for Ben.
  const pay = await create("cleo", {
    title: "Pay",
    parentId: team.id,
    access: "private",
  });
  await share("cleo", pay.id, { people: { ben: "viewer" } });
  const { file } = await done("POST", `/${pay.id}/copy`, "ben", {});
  assert.equal(await roleOf("dev", file.id), null);
  assert.equal(await roleOf("ben", file.id), "owner");
  assert.deepEqual(await seen("dev"), ["Team"]);
});

test("nobody hears of a private copy while it is being made", async () => {
  const shut = await folder("ben", { title: "Shut", access: "private" });
  const page = await create("ben", { title: "Pay", parentId: shut.id });
  await create("ben", { title: "Inside", parentId: page.id });
  const dev = await hq.listen("dev");
  const { file } = await done("POST", `/${page.id}/copy`, "ben", {
    parentId: null,
  });
  const told = await dev.stop();
  assert.doesNotMatch(told, /file_changed/);
  assert.equal(await roleOf("dev", file.id), null);
});

test("someone who may only look gets a copy of their own", async () => {
  const board = await folder("cleo", { title: "Board" });
  await share("cleo", board.id, { access: "public", everyone: "viewer" });
  const page = await create("cleo", { title: "Rules", parentId: board.id });
  const { file } = await done("POST", `/${page.id}/copy`, "ben", {});
  assert.equal(file.parentId, null);
  assert.equal(file.role, "owner");
});

/* The trash. */

test("taking a file out of the trash gives nobody more than they had", async () => {
  const board = await folder("cleo", { title: "Board" });
  await share("cleo", board.id, {
    access: "public",
    everyone: "viewer",
    people: { ben: "editor" },
  });
  const page = await create("cleo", { title: "Rules", parentId: board.id });
  await done("POST", `/${board.id}/trash`, "cleo");
  await done("POST", `/${page.id}/untrash`, "ben");
  assert.equal(await roleOf("dev", page.id), "viewer");
  assert.equal(await roleOf("ben", page.id), "editor");
});

test("people of a private folder keep what one of them took out of the trash", async () => {
  const team = await folder("cleo", { title: "Team", access: "private" });
  await share("cleo", team.id, { people: { ben: "editor", dev: "viewer" } });
  const page = await create("cleo", { title: "Pay", parentId: team.id });
  await done("POST", `/${team.id}/trash`, "cleo");
  await done("POST", `/${page.id}/untrash`, "ben");
  assert.equal(await roleOf("ben", page.id), "editor");
  assert.equal(await roleOf("dev", page.id), "viewer");
});

/* Databases. */

const database = async (as = "cleo", ...columns) => {
  const db = await create(as, { kind: "database", title: "Staff" });
  if (columns.length)
    await done("POST", `/${db.id}/database`, as, {
      changes: columns.map((column) => ({ do: "column.add", column })),
    });
  return db;
};
const add = async (as, db, ...rows) =>
  (await done("POST", `/${db.id}/database/rows`, as, { rows })).files;
const note = { id: "note", name: "Note", type: "text" };

test("search forgets a row that is made private", async () => {
  const db = await database("cleo", note);
  const [row] = await add("cleo", db, {
    title: "Quentin",
    values: { note: "severance" },
  });
  await hq.server.files.databases.flush();
  assert.equal((await found("ben", "severance"))[0]?.fileId, db.id);
  await share("cleo", row.id, { access: "private" });
  await hq.server.files.databases.flush();
  assert.deepEqual(await found("ben", "severance"), []);
  assert.deepEqual(await found("ben", "quentin"), []);
  // And finds it again.
  await share("cleo", row.id, { access: null });
  await hq.server.files.databases.flush();
  assert.equal((await found("ben", "severance"))[0]?.fileId, db.id);
});

test("search forgets a row that is thrown away or moved out", async () => {
  const db = await database("cleo", note);
  const [one, two] = await add(
    "cleo",
    db,
    { title: "Quentin", values: { note: "severance" } },
    { title: "Rosa", values: { note: "raise" } },
  );
  await hq.server.files.databases.flush();
  await done("POST", `/${one.id}/trash`, "cleo");
  await done("PATCH", `/${two.id}`, "cleo", { parentId: null });
  await hq.server.files.databases.flush();
  const inDatabase = async (q) =>
    (await found("ben", q)).some((h) => h.fileId === db.id);
  assert.equal(await inDatabase("severance"), false);
  assert.equal(await inDatabase("raise"), false);
});

test("another type for a column shows nothing of a private row", async () => {
  const db = await database("cleo", note);
  const [open, shut] = await add(
    "cleo",
    db,
    { title: "Rosa", values: { note: "Raise" } },
    { title: "Quentin", values: { note: "Severance" } },
  );
  await share("cleo", shut.id, { access: "private" });
  await done("POST", `/${db.id}/database`, "ben", {
    changes: [{ do: "column.type", id: "note", to: { type: "select" } }],
  });
  const { file } = await done("GET", `/${db.id}`, "dev");
  assert.doesNotMatch(JSON.stringify(file), /Severance/);
  assert.match(JSON.stringify(file), /Raise/);
  assert.ok((await done("GET", `/${open.id}`, "dev")).file.props.values.note);
  // Whoever may see the row has not lost what was in it.
  await done("POST", `/${db.id}/database`, "ben", {
    changes: [{ do: "column.type", id: "note", to: { type: "text" } }],
  });
  const { markdown } = await done("GET", `/${db.id}/markdown`, "cleo");
  assert.match(markdown, /Quentin.*Severance/);
  assert.match(markdown, /Rosa.*Raise/);
});

test("nothing of a private database or row comes through a relation", async () => {
  const pay = await database("cleo", { id: "sum", name: "Sum", type: "text" });
  await share("cleo", pay.id, { access: "private" });
  const [secret] = await add("cleo", pay, {
    title: "Quentin",
    values: { sum: "Severance" },
  });
  const teams = await database("cleo", {
    id: "who",
    name: "Who",
    type: "relation",
    databaseId: pay.id,
  });
  await done("POST", `/${teams.id}/database`, "cleo", {
    changes: [
      { id: "sums", name: "Sums", type: "rollup", relation: "who" },
      { id: "calc", name: "Calc", type: "formula", formula: 'prop("Sums")' },
    ].map((column) => ({
      do: "column.add",
      column: { ...column, column: "sum", show: "all" },
    })),
  });
  const [team] = await add("cleo", teams, {
    title: "Design",
    values: { who: [secret.id] },
  });
  const all = async (who) => {
    const said = [];
    for (const path of [
      "",
      `/${teams.id}`,
      `/${team.id}`,
      `/${teams.id}/markdown`,
      `/${team.id}/markdown`,
      `/${team.id}/links`,
      `/${teams.id}/history`,
      "/search?q=severance",
      "/search?q=quentin",
    ])
      said.push(JSON.stringify(await done("GET", path, who)));
    return said.join("\n");
  };
  await hq.server.files.databases.flush();
  // Cleo, who may see both, finds it, so there is something to hide.
  const { markdown: whole } = await done(
    "GET",
    `/${teams.id}/markdown`,
    "cleo",
  );
  assert.match(whole, /Design.*Quentin.*Severance.*Severance/);
  assert.doesNotMatch(await all("ben"), /Severance|Quentin/);
  // Nor by taking a copy, or by working on it with one's own hands.
  const { file } = await done("POST", `/${teams.id}/copy`, "ben", {});
  const { markdown } = await done("GET", `/${file.id}/markdown`, "ben");
  assert.doesNotMatch(markdown, /Severance|Quentin/);
  for (const id of ["who", "sums", "calc"])
    await done("POST", `/${teams.id}/database`, "ben", {
      changes: [{ do: "column.type", id, to: { type: "text" } }],
    });
  assert.doesNotMatch(await all("ben"), /Severance|Quentin/);
});

/* What others are told. */

test("a file does not say which private folder it is in", async () => {
  const board = await folder("cleo", { title: "Board", access: "private" });
  const page = await create("cleo", { title: "Menu", parentId: board.id });
  await share("cleo", page.id, { people: { ben: "viewer" } });
  const { file } = await done("GET", `/${page.id}`, "ben");
  const people = await done("GET", `/${page.id}/people`, "ben");
  assert.ok(!JSON.stringify([file, people]).includes(board.id));
  // Only that something decides who it is for besides itself.
  assert.deepEqual([file.parentId, file.isInFolder], [null, true]);
});

test("an agent that others hear starts from nothing private", async () => {
  await create("ben", { title: "Severance plan", access: "private" });
  await create("ben", { title: "Severance rules" });
  const about = await hq.server.files.related("ben", "What about severance?");
  assert.deepEqual(
    about.map((f) => f.title),
    ["Severance rules"],
  );
});

/* People who come and go. */

const people = (as, op, key, about = {}) =>
  hq.call("POST", "/workspace/changes", {
    as,
    body: { change: { collection: "people", op, key, ...about } },
  });
const newPerson = (as, id) =>
  people(as, "create", id, {
    value: { name: "New", handle: `@${id}2`, email: `${id}2@new.example` },
  });

test("nobody new gets the files of someone who left", async () => {
  await hq.join("owner");
  await hq.join("reader");
  const { id } = await create("owner", { title: "Will", access: "private" });
  await share("owner", id, { people: { reader: "viewer" } });
  for (const who of ["owner", "reader"]) {
    assert.equal((await people("ana", "delete", who)).status, 200);
    const again = await newPerson("cleo", who);
    assert.equal(again.status, 409);
    assert.match(again.body.error, /already taken/);
  }
  // The pages of the company brain belong to this one.
  assert.equal((await newPerson("cleo", "hq")).status, 409);
  assert.equal((await newPerson("cleo", "nobody-yet")).status, 200);
});

test("who is no admin any more hears nothing more of private files", async () => {
  const permit = (change) =>
    people("ana", "update", "dev", { lists: { permissions: change } });
  assert.equal((await permit({ add: ["admin"], remove: [] })).status, 200);
  const { id } = await create("ben", { title: "Pay", access: "private" });
  await done("POST", `/${id}/presence`, "dev", { clientId: "dev" });
  await done("POST", `/${id}/presence`, "ben", { clientId: "ben" });
  assert.equal((await permit({ add: [], remove: ["admin"] })).status, 200);
  const dev = await hq.listen("dev");
  await done("POST", `/${id}/presence`, "ben", { clientId: "ben", state: "a" });
  assert.doesNotMatch(await dev.stop(), new RegExp(id));
});

test("someone shut out is shut out, also when the brain cannot be saved", async () => {
  const { id } = await create("ben", { title: "Pay", access: "private" });
  await share("ben", id, { people: { cleo: "editor" } });
  await done("POST", `/${id}/presence`, "cleo", { clientId: "cleo" });
  const { brain } = hq.server.files;
  const { settle } = brain;
  brain.settle = async () => {
    throw new Error("git is full");
  };
  try {
    await files("POST", `/${id}/people`, "ben", { people: { cleo: null } });
  } finally {
    brain.settle = settle;
  }
  const cleo = await hq.listen("cleo");
  await done("POST", `/${id}/presence`, "ben", { clientId: "ben", state: "a" });
  assert.doesNotMatch(await cleo.stop(), new RegExp(id));
});

/* The company brain, which has addresses of its own from before Files. */

test("a document of the brain changes only for those who may edit its page", async () => {
  await hq.db.exec(
    `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, member_ids_json)
     VALUES ('handbook', 'co/handbook', 'v', '', 'main', '', '', 1, 0, '[]')`,
  );
  const remember = (as, content, more = {}) =>
    hq.call("POST", "/brain/remember", {
      as,
      body: {
        repoId: "handbook",
        relPath: "rules.md",
        title: "Rules",
        content,
        author: "ana",
        ...more,
      },
    });
  const settled = async () => {
    // The page follows after the answer.
    await new Promise((resolve) => setTimeout(resolve, 150));
    return (await done("GET", "", "ben")).files.find(
      (f) => f.title === "Rules",
    );
  };
  assert.equal((await remember("ana", "No smoking")).status, 200);
  const page = await settled();
  await share("ana", page.id, { access: "public", everyone: "viewer" });

  assert.equal((await remember("ben", "Smoke")).status, 403);
  const late = await hq.call("POST", "/sync", {
    as: "ben",
    body: {
      kind: "brain_remember",
      payload: { repoId: "handbook", path: "rules", summary: "Smoke" },
    },
  });
  assert.equal(late.status, 403);
  await settled();
  const text = async () =>
    (await done("GET", `/${page.id}/markdown`, "ben")).markdown;
  assert.equal(await text(), "No smoking");

  // Someone who may write is known by who they are and not by what they say.
  await share("ana", page.id, { people: { ben: "editor" } });
  assert.equal((await remember("ben", "Smoke outside")).status, 200);
  await settled();
  assert.equal(await text(), "Smoke outside");
  const { versions } = await done("GET", `/${page.id}/history`, "ben");
  assert.deepEqual(versions[0].authors, ["ben"]);
});
