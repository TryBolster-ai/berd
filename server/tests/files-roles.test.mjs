import assert from "node:assert/strict";
import fs from "node:fs";
import { after, before, test } from "node:test";
import * as Y from "yjs";
import { blankFile } from "../files/blank.mjs";
import { startServer } from "./helpers.mjs";

/* Every address of Files, asked by everyone there can be. What each may do is written
   down here once more, apart from the code, so that a change to one shows. */

const realFetch = globalThis.fetch;
const realKey = process.env.ANTHROPIC_API_KEY;
let hq;

const ROLES = ["viewer", "commenter", "editor", "owner"];
/** "removed" could edit, had the file open, and was just taken off it. */
const PEOPLE = ["outsider", "removed", ...ROLES, "admin"];

/** What the model says, to whoever asks. */
const answer = [
  { type: "message_start", message: { usage: { input_tokens: 1 } } },
  {
    type: "content_block_delta",
    delta: { type: "text_delta", text: "<reply>Fine</reply>" },
  },
  {
    type: "message_delta",
    delta: { stop_reason: "end_turn" },
    usage: { output_tokens: 1 },
  },
]
  .map((e) => `data: ${JSON.stringify(e)}\n\n`)
  .join("");

before(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.fetch = async (url, init) =>
    String(url).startsWith("http://127.0.0.1")
      ? realFetch(url, init)
      : new Response(answer);
  hq = await startServer();
  for (const id of PEOPLE) await hq.join(id);
  await hq.db.exec("UPDATE users SET permissions_json = ? WHERE id = 'admin'", [
    '["admin"]',
  ]);
});
after(async () => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = realKey;
  await hq.close();
});

const ask = async (method, path, as, body) => {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(`${hq.base}/files${path}`, {
    method,
    headers: as ? { Authorization: `Bearer ${hq.tokens[as]}` } : {},
    body: raw || body === undefined ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, body: json, text };
};
const done = async (...args) => {
  const res = await ask(...args);
  assert.equal(res.status, 200, `${args[0]} ${args[1]}: ${res.text}`);
  return res.body;
};

const SECRET = "Severance";
/** One file of each kind, all made by the owner. */
const MAKE = {
  page: (where) =>
    done("POST", "", "owner", {
      kind: "page",
      title: SECRET,
      markdown: "Words",
      ...where,
    }),
  folder: (where) =>
    done("POST", "", "owner", { kind: "folder", title: SECRET, ...where }),
  database: (where) =>
    done("POST", "", "owner", { kind: "database", title: SECRET, ...where }),
  text: (where) => upload(`${SECRET}.txt`, Buffer.from("Words"), where),
  film: (where) => upload(`${SECRET}.mp4`, Buffer.from("film"), where),
  word: (where) => upload(`${SECRET}.docx`, blankFile("document").data, where),
};
const upload = (name, data, { parentId = "", access = "" } = {}) =>
  done(
    "POST",
    `/upload?name=${name}${access && `&access=${access}`}${parentId && `&parentId=${parentId}`}`,
    "owner",
    data,
  );

const HERE = { clientId: "tab" };
/** Who is named on the file or its folder, as the owner would do it. */
const share = (id, more = {}) =>
  done("POST", `/${id}/people`, "owner", {
    people: {
      viewer: "viewer",
      commenter: "commenter",
      editor: "editor",
      removed: "editor",
    },
    ...more,
  });

/** The ways in which a file comes to be for someone. */
const WAYS = {
  "named on it": async (kind) => {
    const { file } = await MAKE[kind]({ access: "private" });
    await share(file.id);
    return { file, shut: file.id };
  },
  "named on its folder": async (kind) => {
    const folder = (await MAKE.folder({ access: "private" })).file;
    await share(folder.id);
    const { file } = await MAKE[kind]({ parentId: folder.id });
    return { file, shut: folder.id };
  },
  "public to look at": async (kind) => {
    const { file } = await MAKE[kind]({ access: "public" });
    await share(file.id, { everyone: "viewer" });
    return { file, shut: file.id, open: "viewer" };
  },
};
/** What the rules say someone is. */
const roleOf = (who, { open = null }) => {
  if (who === "admin") return "owner";
  return ROLES.includes(who) ? who : open;
};

/* Each line is an address as routes.mjs has it, who may use it, and an example.
   `on` is the kind of file, a page without it. `of` makes what the request is about,
   as the owner, and hands it to the example. `answers` is what someone who may use it
   hears when that is not 200. */
const comment = async ({ id }) =>
  (await done("POST", `/${id}/comments`, "owner", { text: "Hm" })).id;
const version = async ({ id }) =>
  (await done("GET", `/${id}/history`, "owner")).current;
const live = async ({ id }) =>
  (await done("POST", `/${id}/live`, "owner", { clientId: "first" })).session;
const row = async ({ id }) =>
  (
    await done("POST", `/${id}/database/rows`, "owner", {
      rows: [{ title: "One" }],
    })
  ).files[0].id;
/** An entry that all of a database can go back to before, with what is read first. */
const moment = async ({ id }) => {
  await row({ id });
  const { events } = await done("GET", `/${id}/history`, "owner");
  const eventId = events.find((e) => e.canGoBack).id;
  const look = await done("POST", `/${id}/database/before`, "owner", {
    eventId,
  });
  return { eventId, state: look.state };
};

const OF_ONE_FILE = [
  ["GET /:id", "viewer", ""],
  ["PATCH /:id", "editor", "", { title: "New" }],
  ["DELETE /:id", "owner", "", undefined, { answers: 400 }],
  ["POST /:id/trash", "editor", "/trash"],
  ["POST /:id/untrash", "editor", "/untrash"],
  ["POST /:id/copy", "viewer", "/copy", { parentId: null }],
  ["template POST ", "viewer", "/template"],
  ["template POST ", "viewer", "/template", undefined, { on: "database" }],
  // There is something in it, which only someone who may fill it is told.
  [
    "template POST start",
    "editor",
    "/template/start",
    { template: "ready-meeting-notes" },
    { answers: 409 },
  ],
  // Those are no versions of it.
  [
    "template POST undo",
    "editor",
    "/template/undo",
    { before: "x", after: "y" },
    { answers: 404 },
  ],
  ["POST /:id/star", "viewer", "/star", { on: true }],
  ["POST /:id/opened", "viewer", "/opened"],
  ["GET /:id/people", "viewer", "/people"],
  ["POST /:id/people", "owner", "/people", { people: { ben: "viewer" } }],
  ["GET /:id/content", "viewer", "/content"],
  ["GET /:id/content", "viewer", "/content", undefined, { on: "text" }],
  [
    "GET /:id/content",
    "editor",
    (_id, v) => `/content?version=${v}`,
    undefined,
    { of: version },
  ],
  ["POST /:id/play", "viewer", "/play", {}, { on: "film" }],
  [
    "POST /:id/play",
    "editor",
    "/play",
    (v) => ({ versionId: v }),
    { on: "film", of: version },
  ],
  [
    "PUT /:id/content",
    "editor",
    "/content",
    Buffer.from("New"),
    { on: "text" },
  ],
  ["POST /:id/repoint", "editor", "/repoint", { ids: {} }],
  [
    "POST /:id/convert",
    "viewer",
    "/convert",
    Buffer.from("New"),
    { on: "word" },
  ],
  ["GET /:id/markdown", "viewer", "/markdown"],
  ["GET /:id/markdown", "viewer", "/markdown", undefined, { on: "database" }],
  ["POST /:id/suggest", "commenter", "/suggest", { instruction: "Shorter" }],
  ["GET /:id/links", "viewer", "/links"],
  ["GET /:id/history", "editor", "/history"],
  [
    "PATCH /:id/history/:sub",
    "editor",
    (_id, v) => `/history/${v}`,
    { name: "First" },
    { of: version },
  ],
  [
    "POST /:id/history/:sub/restore",
    "editor",
    (_id, v) => `/history/${v}/restore`,
    undefined,
    { of: version },
  ],
  ["POST /:id/sync", "viewer", "/sync", { ...HERE }],
  // Not a change that can be read, which only someone who may send one is told.
  [
    "POST /:id/sync",
    "commenter",
    "/sync",
    { ...HERE, update: "x" },
    { answers: 400 },
  ],
  ["POST /:id/presence", "viewer", "/presence", (_, as) => ({ clientId: as })],
  ["GET /:id/comments", "viewer", "/comments"],
  ["POST /:id/comments", "commenter", "/comments", { text: "Hi" }],
  [
    "PATCH /:id/comments/:sub",
    "commenter",
    (_id, c) => `/comments/${c}`,
    { resolved: true },
    { of: comment },
  ],
  // Its owner wrote it, so only they and an admin may.
  [
    "DELETE /:id/comments/:sub",
    "owner",
    (_id, c) => `/comments/${c}`,
    undefined,
    { of: comment },
  ],

  ["preview GET ", "viewer", "/preview"],
  ["preview GET ", "viewer", "/preview", undefined, { on: "text" }],
  ["preview GET ", "viewer", "/preview", undefined, { on: "film" }],
  // A picture of one dot.
  [
    "preview PUT ",
    "editor",
    "/preview?rev=1",
    Buffer.from("ffd8ffc0000b080001000101011100", "hex"),
    { on: "film" },
  ],

  ["agent GET ", "viewer", "/agent"],
  ["agent POST ", "viewer", "/agent", { message: "What is this?" }],
  ["agent DELETE ", "viewer", "/agent"],
  ["agent POST /:message", "viewer", "/agent/stop"],
  [
    "agent POST /:message/undo",
    "editor",
    "/agent/msg-1/undo",
    {},
    { answers: 400 },
  ],
  ["agent POST /:message/done", "editor", "/agent/msg-1/done", {}],

  ["live POST ", "viewer", "/live", HERE, { on: "word" }],
  [
    "live POST send",
    "editor",
    "/live/send",
    (session) => ({ ...HERE, session, n: 1, kind: "changes", body: {} }),
    { on: "word", of: live, answers: 409 },
  ],
  [
    "live POST may-write",
    "editor",
    "/live/may-write",
    (session) => ({ ...HERE, session }),
    { on: "word", of: live, answers: 409 },
  ],
  [
    "live POST still-writing",
    "editor",
    "/live/still-writing",
    (session) => ({ ...HERE, session }),
    { on: "word", of: live, answers: 409 },
  ],
  [
    "live POST done-writing",
    "editor",
    "/live/done-writing",
    (session) => ({ ...HERE, session }),
    { on: "word", of: live, answers: 409 },
  ],
  [
    "live GET base",
    "viewer",
    (_id, session) => `/live/base?session=${session}`,
    undefined,
    { on: "word", of: live, answers: 409 },
  ],
  [
    "live PUT base",
    "editor",
    (_id, session) => `/live/base?session=${session}`,
    Buffer.from("base"),
    { on: "word", of: live },
  ],
  [
    "live GET media",
    "viewer",
    (_id, session) => `/live/media?session=${session}&name=1.png`,
    undefined,
    { on: "word", of: live, answers: 404 },
  ],
  [
    "live PUT media",
    "editor",
    (_id, session) => `/live/media?session=${session}&name=1.png`,
    Buffer.from("png"),
    { on: "word", of: live },
  ],
  [
    "live PUT file",
    "editor",
    (_id, session) => `/live/file?session=${session}&clientId=tab&seq=0`,
    Buffer.from("docx"),
    { on: "word", of: live, answers: 409 },
  ],

  [
    "database POST ",
    "editor",
    "/database",
    { changes: [{ do: "column.add", column: { name: "Pay", type: "text" } }] },
    { on: "database" },
  ],
  [
    "database POST rows",
    "editor",
    "/database/rows",
    { rows: [{ title: "Two" }] },
    { on: "database" },
  ],
  [
    "database PATCH rows",
    "editor",
    "/database/rows",
    (id) => ({ rows: [{ id, title: "Two" }] }),
    { on: "database", of: row },
  ],
  [
    "database POST duplicate",
    "editor",
    "/database/duplicate",
    (id) => ({ ids: [id] }),
    { on: "database", of: row },
  ],
  [
    "database POST trash",
    "editor",
    "/database/trash",
    (id) => ({ ids: [id] }),
    { on: "database", of: row },
  ],
  [
    "database POST before",
    "editor",
    "/database/before",
    (about) => about,
    { on: "database", of: moment },
  ],
  [
    "database POST back",
    "editor",
    "/database/back",
    (about) => about,
    { on: "database", of: moment },
  ],
];
/** Not about one file somebody names, so each has a test of its own further down. */
const OTHERS = [
  "GET ",
  "GET /office",
  "POST ",
  "POST /upload",
  "GET /search",
  "GET /web",
  "GET /inbox",
  "POST /inbox",
  "POST /:id/request",
  // In files-templates.test.mjs.
  "template GET all",
  "template POST all",
];

/** Everything HQ keeps about files. */
const TABLES = [
  "hq_files",
  "hq_file_members",
  "hq_file_versions",
  "hq_file_events",
  "hq_file_marks",
  "hq_file_comments",
  "hq_file_text",
  "hq_file_chats",
  "hq_file_notices",
  "hq_page_docs",
  "hq_page_updates",
  "hq_page_clients",
  "hq_live_media",
  "hq_file_previews",
  "hq_database_past",
];
const everything = async () => {
  // Or the history of a page someone wrote in before is saved in between.
  await hq.server.files.pages.flush();
  const out = [];
  for (const table of TABLES)
    out.push(
      ...(await hq.db.queryAll(`SELECT * FROM ${table}`)).map(
        (r) => `${table} ${JSON.stringify(r)}`,
      ),
    );
  return out.sort();
};

const asked = (like, ...args) =>
  typeof like === "function" ? like(...args) : like;

test("the table below has every address there is", () => {
  const cases = (file, prefix = "") =>
    [
      ...fs
        .readFileSync(new URL(`../files/${file}`, import.meta.url), "utf8")
        .matchAll(/^ {4}case "([^"]+)":/gm),
    ].map((m) => prefix + m[1]);
  assert.deepEqual(
    [...new Set([...OF_ONE_FILE.map(([name]) => name), ...OTHERS])].sort(),
    [
      ...cases("routes.mjs").map((c) => c.replace(/^ {2}/, "")),
      ...cases("agent/routes.mjs", "agent "),
      ...cases("liveRoutes.mjs", "live "),
      ...cases("previews/routes.mjs", "preview "),
      ...cases("templates/routes.mjs", "template "),
      ...cases("database/routes.mjs", "database "),
    ].sort(),
  );
});

for (const [way, make] of Object.entries(WAYS))
  test(`who may do what with a file: ${way}`, async () => {
    const wrong = [];
    for (const [name, needed, path, body, more = {}] of OF_ONE_FILE) {
      const { on = "page", of, answers = 200 } = more;
      for (const who of [null, ...PEOPLE]) {
        await hq.db.exec("DELETE FROM hq_files");
        for (const table of TABLES.slice(1))
          await hq.db.exec(`DELETE FROM ${table}`);
        const made = await make(on);
        const { file, shut } = made;
        await done("POST", `/${file.id}/presence`, "removed", {
          clientId: "removed",
        });
        const about = await of?.(file);
        await done("POST", `/${shut}/people`, "owner", {
          people: { removed: null },
        });
        const before = await everything();
        const res = await ask(
          name.replace(/^[a-z]+ /, "").split(" ")[0],
          `/${file.id}${asked(path, file.id, about)}`,
          who,
          asked(body, about, who),
        );
        await hq.server.files.chats.idle();
        const role = who && roleOf(who, made);
        const may = role && ROLES.indexOf(role) >= ROLES.indexOf(needed);
        const expected = !who ? 401 : !role ? 404 : may ? answers : 403;
        const say = `${name} (${on}) as ${who ?? "a stranger"}`;
        if (res.status !== expected)
          wrong.push(`${say}: ${res.status} and not ${expected}, ${res.text}`);
        if (may) continue;
        if (res.text.includes(SECRET) || res.text.includes("Words"))
          wrong.push(`${say}: is told what is in it, ${res.text}`);
        const now = await everything();
        const changed = now.filter((r) => !before.includes(r));
        if (changed.length || now.length !== before.length)
          wrong.push(`${say}: changed ${changed}`);
      }
    }
    assert.deepEqual(wrong, []);
  });

/** One step of someone writing in a page. */
const typed = () => {
  const doc = new Y.Doc();
  doc.getXmlFragment("default").insert(0, [new Y.XmlElement("paragraph")]);
  return Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
};
const eventsAbout = (text, ...ids) =>
  text
    .split("\n\n")
    .filter((e) => ids.some((id) => e.includes(id)))
    .map((e) => /^event: (\w+)/m.exec(e)[1]);

const NONE = new Set();
const QUIET = new Set(["file_presence", "file_changed"]);

test("what happens in a file is told only to those who may see it", async () => {
  assert.equal((await fetch(`${hq.base}/events`)).status, 401);
  for (const [way, make] of Object.entries(WAYS)) {
    const made = await make("page");
    const { file, shut } = made;
    const listening = {};
    for (const who of PEOPLE) {
      const res = await ask("POST", `/${file.id}/presence`, who, {
        clientId: who,
      });
      assert.equal(res.status, who === "outsider" && !made.open ? 404 : 200);
      listening[who] = await hq.listen(who);
    }
    await done("POST", `/${shut}/people`, "owner", {
      people: { removed: null },
    });
    const at = `/${file.id}`;
    await done("PATCH", at, "editor", { title: "Renamed" });
    await done("POST", `${at}/sync`, "editor", {
      clientId: "editor",
      update: typed(),
    });
    await done("POST", `${at}/presence`, "viewer", {
      clientId: "viewer",
      state: "here",
    });
    await done("POST", `${at}/comments`, "commenter", {
      text: "Look @outsider @removed @viewer",
    });
    await done("POST", `${at}/agent`, "viewer", { message: "What is this?" });
    await hq.server.files.chats.idle();
    await done("POST", `${at}/trash`, "editor");

    for (const who of PEOPLE) {
      const text = await listening[who].stop();
      const told = eventsAbout(text, file.id, shut);
      const say = `${way}, ${who}: ${told}`;
      const role = roleOf(who, made);
      if (role) {
        for (const event of ["file_changed", "file_update", "file_comments"])
          assert.ok(told.includes(event), say);
        // Their own talk with the agent, and being named.
        assert.equal(told.includes("file_chat"), who === "viewer", say);
      } else if (who === "removed") {
        // Until they were taken off, that others came. Then that it is gone for them,
        // once, and nothing of what came after.
        assert.equal(told.indexOf("file_changed"), told.length - 1, say);
        assert.deepEqual(new Set(told).difference(QUIET), NONE, say);
      } else assert.deepEqual(told, [], say);
      assert.equal(/Severance|Renamed|Look @/.test(text), false, say);
    }
    const inboxOf = async (who) =>
      (await done("GET", "/inbox", who)).notices.filter(
        (n) => n.fileId === file.id && n.kind === "mention",
      ).length;
    assert.deepEqual(
      [await inboxOf("outsider"), await inboxOf("removed")],
      made.open ? [1, 1] : [0, 0],
    );
    assert.equal(await inboxOf("viewer"), 1);
  }
});

test("lists, search and what is new hold only what each person may see", async () => {
  for (const path of ["", "/office", "/search?q=Sev", "/inbox", "/web?url=x"])
    assert.equal((await ask("GET", path)).status, 401, path);
  assert.equal((await ask("POST", "/inbox", null, {})).status, 401);
  for (const [way, make] of Object.entries(WAYS)) {
    await hq.db.exec("DELETE FROM hq_files");
    const made = await make("page");
    const { file, shut } = made;
    await done("POST", `/${file.id}/comments`, "owner", {
      text: `${SECRET} @removed`,
    });
    const about = async (who, path) =>
      (await done("GET", path, who))[path === "/inbox" ? "notices" : "files"]
        .length;
    if (!made.open) assert.ok((await about("removed", "/inbox")) > 0);
    await done("POST", `/${shut}/people`, "owner", {
      people: { removed: null },
    });
    for (const who of PEOPLE) {
      const say = `${way}, ${who}`;
      const role = roleOf(who, made);
      const list = (await done("GET", "", who)).files;
      const listed = list.find((f) => f.id === file.id);
      assert.equal(listed?.role ?? null, role, say);
      const found = await ask("GET", `/search?q=${SECRET}`, who);
      const inbox = await ask("GET", "/inbox", who);
      if (role) continue;
      for (const { text } of [found, inbox, { text: JSON.stringify(list) }]) {
        assert.equal(text.includes(SECRET), false, say);
        assert.equal(text.includes(file.id), false, say);
        assert.equal(text.includes(shut), false, say);
      }
    }
  }
});

test("a file is made only in a place where one may change things", async () => {
  const made = await WAYS["named on it"]("folder");
  const parentId = made.file.id;
  await done("POST", `/${parentId}/people`, "owner", {
    people: { removed: null },
  });
  const before = await everything();
  for (const who of [null, ...PEOPLE]) {
    const role = who && roleOf(who, made);
    const may = role && ROLES.indexOf(role) >= ROLES.indexOf("editor");
    const expected = !who ? 401 : !role ? 404 : may ? 200 : 403;
    const elsewhere = await done("POST", "", who ?? "owner", { kind: "page" });
    const had = await everything();
    for (const [method, path, body] of [
      ["POST", "", { kind: "page", title: "In", parentId }],
      ["POST", `/upload?name=in.txt&parentId=${parentId}`, Buffer.from("In")],
      ["POST", `/upload?name=in.md&parentId=${parentId}`, Buffer.from("In")],
      ["POST", `/${elsewhere.file.id}/copy`, { parentId }],
      ["POST", "/templates", { template: "ready-meeting-notes", parentId }],
      ["PATCH", `/${elsewhere.file.id}`, { parentId }],
    ]) {
      const { status, text } = await ask(method, path, who, body);
      assert.equal(status, expected, `${method} ${path} as ${who}: ${text}`);
      assert.equal(text.includes(SECRET), false);
    }
    if (!may) assert.deepEqual(await everything(), had, String(who));
  }
  assert.ok((await everything()).length > before.length);
});

test("asking to be let in says nothing about what is there", async () => {
  const { file, shut } = await WAYS["named on it"]("page");
  await done("POST", `/${shut}/people`, "owner", { people: { removed: null } });
  const request = (who, id) =>
    ask("POST", `/${id}/request`, who, { message: "Please" });
  assert.equal((await request(null, file.id)).status, 401);
  const answers = [];
  for (const who of ["outsider", "removed", "viewer", "admin"])
    answers.push(await request(who, file.id));
  answers.push(await request("outsider", "file-of-nobody"));
  for (const a of answers) assert.deepEqual(a, answers[0]);
  const { notices } = await done("GET", "/inbox", "owner");
  assert.deepEqual(
    notices
      .filter((n) => n.fileId === file.id && n.kind === "request")
      .map((n) => n.fromId)
      .sort(),
    ["outsider", "removed"],
  );
});

test("the address of a film stops working for someone who is taken off it", async () => {
  const { file, shut } = await WAYS["named on its folder"]("film");
  const tickets = {};
  for (const who of ["removed", "viewer"])
    tickets[who] = await done("POST", `/${file.id}/play`, who, {});
  const play = async (who) =>
    (await fetch(new URL(tickets[who].path, hq.base))).status;
  assert.deepEqual([await play("removed"), await play("viewer")], [200, 200]);
  await done("POST", `/${shut}/people`, "owner", { people: { removed: null } });
  assert.deepEqual([await play("removed"), await play("viewer")], [404, 200]);
});
