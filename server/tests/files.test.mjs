import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import * as Y from "yjs";
import { markdownToPage } from "../shared/page/format.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const files = (method, route, as, body) =>
  hq.call(method, `/files${route}`, { as, body });
/** The answer, after checking that it worked. */
const done = async (method, route, as, body) => {
  const res = await files(method, route, as, body);
  assert.equal(res.status, 200, `${method} ${route}: ${res.body?.error}`);
  return res.body;
};
const create = async (as, input) => (await done("POST", "", as, input)).file;
const upload = (as, name, data, extra = "") =>
  fetch(`${hq.base}/files/upload?name=${encodeURIComponent(name)}${extra}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
    body: data,
  }).then((r) => r.json());
const save = async (as, id, data, query = "") => {
  const res = await fetch(`${hq.base}/files/${id}/content${query}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
    body: data,
  });
  return { status: res.status, body: await res.json() };
};
const read = async (as, id, query = "") => {
  const res = await fetch(`${hq.base}/files/${id}/content${query}`, {
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
  });
  return res.text();
};
const seen = async (as) =>
  (await done("GET", "", as)).files.map((f) => f.title).sort();

/** A browser with a page open. */
async function editor(as, id) {
  const doc = new Y.Doc();
  const b64 = (u) => Buffer.from(u).toString("base64");
  const sync = async (body) => {
    const out = await done("POST", `/${id}/sync`, as, body);
    if (out.update) Y.applyUpdate(doc, Buffer.from(out.update, "base64"));
    return out;
  };
  await sync({ clientId: as });
  const all = () => b64(Y.encodeStateAsUpdate(doc));
  const say = (text) => {
    const before = Y.encodeStateVector(doc);
    const p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText(text)]);
    const page = doc.getXmlFragment("default");
    page.insert(page.length, [p]);
    return b64(Y.encodeStateAsUpdate(doc, before));
  };
  return {
    doc,
    all,
    say,
    sync,
    type: (text) => sync({ clientId: as, update: say(text) }),
    catchUp: () => sync({ clientId: as, known: b64(Y.encodeStateVector(doc)) }),
    text: () => doc.getXmlFragment("default").toString(),
  };
}

test("everyone can see and edit a public file", async () => {
  const page = await create("ben", { title: "Plan" });
  assert.deepEqual(await seen("ana"), ["Plan"]);
  await done("PATCH", `/${page.id}`, "ana", { title: "Big plan" });
  assert.deepEqual(await seen("ben"), ["Big plan"]);
  assert.equal((await done("GET", `/${page.id}`, "ana")).file.role, "owner");
});

test("a private file is for its own people, and admins", async () => {
  // Ana is the admin, so the file is hers and Ben is the one kept out.
  const page = await create("ana", { title: "Secret", access: "private" });
  assert.deepEqual(await seen("ben"), []);
  for (const [method, route, body] of [
    ["GET", ""],
    ["PATCH", "", { title: "Mine" }],
    ["GET", "/content"],
    ["GET", "/history"],
    ["GET", "/people"],
    ["GET", "/comments"],
    ["GET", "/markdown"],
    ["POST", "/sync", { clientId: "x" }],
    ["POST", "/presence", { clientId: "x" }],
    ["POST", "/copy", {}],
    ["POST", "/trash", {}],
  ])
    assert.equal(
      (await files(method, `/${page.id}${route}`, "ben", body)).status,
      404,
      `${method} ${route}`,
    );
  const looking = { people: { ben: "viewer" } };
  await done("POST", `/${page.id}/people`, "ana", looking);
  assert.deepEqual(await seen("ben"), ["Secret"]);
  assert.equal(
    (await files("PATCH", `/${page.id}`, "ben", { title: "x" })).status,
    403,
  );
  await done("POST", `/${page.id}/people`, "ana", { people: { ben: null } });
  assert.deepEqual(await seen("ben"), []);
});

test("an admin can do anything with someone's private file", async () => {
  const page = await create("ben", { title: "Diary", access: "private" });
  const { files: list } = await done("GET", "", "ana");
  assert.equal(list[0].onlyAsAdmin, true);
  await done("PATCH", `/${page.id}`, "ana", { title: "Renamed" });
  await done("POST", `/${page.id}/people`, "ana", { access: "public" });
  await done("POST", `/${page.id}/trash`, "ana", {});
  await done("DELETE", `/${page.id}`, "ana");
  assert.deepEqual(await seen("ben"), []);
});

test("only its owner or an admin decides who a file is for", async () => {
  const page = await create("ana", { title: "Shared" });
  const shut = { access: "private" };
  assert.equal(
    (await files("POST", `/${page.id}/people`, "ben", shut)).status,
    403,
  );
  // Nor by moving it somewhere private.
  const own = await create("ben", { kind: "folder", title: "B", ...shut });
  assert.equal(
    (await files("PATCH", `/${page.id}`, "ben", { parentId: own.id })).status,
    403,
  );
});

test("what is in a private folder is private until it is given its own setting", async () => {
  const folder = await create("ana", {
    kind: "folder",
    title: "Board",
    access: "private",
  });
  const inside = await create("ana", { title: "Pay", parentId: folder.id });
  assert.deepEqual(await seen("ben"), []);
  await done("POST", `/${inside.id}/people`, "ana", { access: "public" });
  const { files: list } = await done("GET", "", "ben");
  assert.deepEqual(
    list.map((f) => [f.title, f.parentId]),
    [["Pay", null]],
  );
  await done("POST", `/${inside.id}/people`, "ana", { access: null });
  await done("POST", `/${folder.id}/people`, "ana", {
    people: { ben: "editor" },
  });
  assert.deepEqual(await seen("ben"), ["Board", "Pay"]);
});

test("a folder cannot go inside itself", async () => {
  const a = await create("ben", { kind: "folder", title: "A" });
  const b = await create("ben", { kind: "folder", title: "B", parentId: a.id });
  assert.equal(
    (await files("PATCH", `/${a.id}`, "ben", { parentId: b.id })).status,
    400,
  );
});

test("two people type in a page at once and nothing is lost", async () => {
  const page = await create("ana", { title: "Notes", markdown: "Start" });
  const [ana, ben] = await Promise.all([
    editor("ana", page.id),
    editor("ben", page.id),
  ]);
  await Promise.all([ana.type("from ana"), ben.type("from ben")]);
  // A repeat, as after an answer that got lost, adds nothing.
  const twice = ana.say("once");
  await ana.sync({ clientId: "ana", update: twice });
  await ana.sync({ clientId: "ana", update: twice });
  await Promise.all([ana.catchUp(), ben.catchUp()]);
  assert.equal(ana.text(), ben.text());
  for (const text of ["Start", "from ana", "from ben"])
    assert.ok(ana.text().includes(text), text);
  assert.equal(ana.text().split("once").length, 2);
});

test("a page keeps its history and can go back", async () => {
  const page = await create("ana", { title: "Notes", markdown: "First" });
  await (await editor("ben", page.id)).type("Second");
  await hq.server.files.pages.flush();
  const { versions } = await done("GET", `/${page.id}/history`, "ana");
  assert.deepEqual(
    versions.map((v) => [v.kind, v.authors]),
    [
      ["edit", ["ben"]],
      ["create", ["ana"]],
    ],
  );
  await done(
    "POST",
    `/${page.id}/history/${versions[1].id}/restore`,
    "ana",
    {},
  );
  const now = await done("GET", `/${page.id}/markdown`, "ben");
  assert.equal(now.markdown, "First");
  const after = await done("GET", `/${page.id}/history`, "ana");
  assert.equal(after.versions[0].kind, "restore");
  assert.equal(after.versions[0].restoredFrom, versions[1].id);
  assert.match(
    await read("ana", page.id, `?version=${versions[0].id}`),
    /Second/,
  );
});

test("saving over someone else's save is refused", async () => {
  const { file } = await upload("ana", "notes.txt", "one");
  assert.equal(file.kind, "text");
  assert.equal(
    (await save("ana", file.id, "two", `?rev=${file.rev}`)).status,
    200,
  );
  assert.equal(
    (await save("ben", file.id, "x", `?rev=${file.rev}`)).status,
    409,
  );
  assert.equal(await read("ben", file.id), "two");
  const { versions } = await done("GET", `/${file.id}/history`, "ben");
  assert.deepEqual(
    versions.map((v) => v.kind),
    ["edit", "upload"],
  );
  assert.equal(await read("ben", file.id, `?version=${versions[1].id}`), "one");
  await done(
    "POST",
    `/${file.id}/history/${versions[1].id}/restore`,
    "ben",
    {},
  );
  assert.equal(await read("ana", file.id), "one");
});

test("saves that follow each other are one entry, until it is named", async () => {
  const { file } = await upload("ana", "a.txt", "0");
  for (const text of ["1", "2", "3"]) await save("ana", file.id, text);
  let { versions } = await done("GET", `/${file.id}/history`, "ana");
  assert.equal(versions.length, 2);
  await done("PATCH", `/${file.id}/history/${versions[0].id}`, "ana", {
    name: "Sent to Joe",
  });
  await save("ben", file.id, "4");
  ({ versions } = await done("GET", `/${file.id}/history`, "ana"));
  assert.deepEqual(
    versions.map((v) => v.name),
    [null, "Sent to Joe", null],
  );
  assert.equal(await read("ana", file.id, `?version=${versions[1].id}`), "3");
});

test("the general file routes never give out what is in Files", async () => {
  await upload("ana", "pay.txt", "secret", "&access=private");
  const row = await hq.db.queryOne(
    "SELECT id FROM blob_objects WHERE category = 'file' ORDER BY created_at DESC",
  );
  for (const method of ["GET", "DELETE"])
    assert.equal(
      (await hq.call(method, `/blobs/${row.id}`, { as: "ben" })).status,
      404,
    );
  const { blobs } = (await hq.call("GET", "/blobs", { as: "ben" })).body;
  assert.ok(!blobs.some((b) => b.id === row.id));
});

test("search finds words in office files, but not in files one may not see", async () => {
  const docx = zipSync({
    "word/document.xml": strToU8(
      "<w:document><w:body><w:p><w:r><w:t>Crane &amp; hoist budget</w:t></w:r></w:p></w:body></w:document>",
    ),
  });
  const { file } = await upload("ana", "Site.docx", docx);
  const find = async (as, q) =>
    (await done("GET", `/search?q=${encodeURIComponent(q)}`, as)).hits;
  assert.equal((await find("ben", "hoist crane"))[0].fileId, file.id);
  assert.match((await find("ben", "& hoist"))[0].snippet, /Crane & hoist/);
  assert.deepEqual(await find("ben", "100%"), []);
  await done("POST", `/${file.id}/people`, "ana", { access: "private" });
  assert.deepEqual(await find("ben", "hoist"), []);
});

test("the trash gives back a folder with everything in it", async () => {
  const folder = await create("ben", { kind: "folder", title: "Old" });
  const page = await create("ben", { title: "In it", parentId: folder.id });
  await done("POST", `/${folder.id}/trash`, "ben", {});
  const { files: list } = await done("GET", "", "ben");
  assert.ok(list.every((f) => f.trashed));
  assert.equal(
    (await files("PATCH", `/${page.id}`, "ben", { title: "x" })).status,
    409,
  );
  assert.equal((await files("DELETE", `/${page.id}`, "ana")).status, 200);
  await done("POST", `/${folder.id}/untrash`, "ben", {});
  assert.deepEqual(await seen("ben"), ["Old"]);
});

test("something taken out of a private folder in the trash stays private", async () => {
  const folder = await create("ana", {
    kind: "folder",
    title: "Board",
    access: "private",
  });
  const page = await create("ana", { title: "Pay", parentId: folder.id });
  await done("POST", `/${folder.id}/trash`, "ana", {});
  await done("POST", `/${page.id}/untrash`, "ana", {});
  assert.deepEqual(await seen("ben"), []);
  assert.equal(
    (await done("GET", `/${page.id}`, "ana")).file.access,
    "private",
  );
});

test("deleting a folder forever leaves what others keep private in it", async () => {
  const folder = await create("ben", { kind: "folder", title: "Team" });
  const mine = await create("ana", {
    title: "Mine",
    parentId: folder.id,
    access: "private",
  });
  // Ana is the admin and may do anything, so this has to be Ben.
  await done("POST", `/${folder.id}/trash`, "ben", {});
  await done("DELETE", `/${folder.id}`, "ben");
  const { file } = await done("GET", `/${mine.id}`, "ana");
  assert.equal(file.parentId, null);
  assert.equal(file.trashed, false);
});

test("a copy is no more open than the first one", async () => {
  const folder = await create("ana", {
    kind: "folder",
    title: "Board",
    access: "private",
  });
  const page = await create("ana", {
    title: "Pay",
    parentId: folder.id,
    markdown: "- a\n- b",
  });
  const { file } = await done("POST", `/${page.id}/copy`, "ana", {
    parentId: null,
  });
  assert.equal(file.access, "private");
  assert.deepEqual(await seen("ben"), []);
  const { markdown } = await done("GET", `/${file.id}/markdown`, "ana");
  assert.equal(markdown, "- a\n- b");
});

test("a file that is in no folder can be copied beside itself", async () => {
  const page = await create("ben", { title: "Mine", access: "private" });
  const { file } = await done("POST", `/${page.id}/copy`, "ben", {});
  assert.equal(file.title, "Copy of Mine");
  assert.equal(file.access, "private");
});

test("someone who may only look can comment only when allowed to", async () => {
  const page = await create("ana", { title: "Draft", access: "private" });
  const give = (role) =>
    done("POST", `/${page.id}/people`, "ana", { people: { ben: role } });
  const say = { text: "Nice", anchor: { quote: "x" } };
  await give("viewer");
  assert.equal(
    (await files("POST", `/${page.id}/comments`, "ben", say)).status,
    403,
  );
  await give("commenter");
  const { id } = await done("POST", `/${page.id}/comments`, "ben", say);
  await done("POST", `/${page.id}/comments`, "ana", {
    threadId: id,
    text: "Ok",
  });
  await done("PATCH", `/${page.id}/comments/${id}`, "ana", { resolved: true });
  const { comments } = await done("GET", `/${page.id}/comments`, "ben");
  assert.deepEqual(
    comments.map((c) => [c.authorId, c.body, Boolean(c.resolvedAt)]),
    [
      ["ben", "Nice", true],
      ["ana", "Ok", false],
    ],
  );
  assert.equal(
    (await files("PATCH", `/${page.id}/comments/${id}`, "ana", { text: "x" }))
      .status,
    403,
  );
  // Suggestions are the only change they may make, see files-suggest.test.mjs.
  const mine = new Y.Doc();
  const line = new Y.XmlElement("paragraph");
  line.insert(0, [new Y.XmlText("Mine")]);
  mine.getXmlFragment("default").insert(0, [line]);
  const update = Buffer.from(Y.encodeStateAsUpdate(mine)).toString("base64");
  assert.equal(
    (await files("POST", `/${page.id}/sync`, "ben", { update })).status,
    403,
  );
  await give("viewer");
  assert.equal(
    (await files("POST", `/${page.id}/sync`, "ben", { update })).status,
    403,
  );
});

test("a browser cannot make a file in someone else's name", async () => {
  const page = await create("ben", {
    title: "x",
    trusted: { ownerId: "ana", brain: { repoId: "r", path: "p" } },
  });
  assert.equal(page.ownerId, "ben");
  assert.equal(page.brain, null);
});

test("whoever only opens a page is not in its history", async () => {
  const page = await create("ana", { title: "Notes", markdown: "First" });
  const { pages } = hq.server.files;
  // Something has to be deleted, as every state of the page tells of that from then on.
  await pages.replace("ana", page.id, markdownToPage("Other"), {
    kind: "edit",
  });
  const ben = await editor("ben", page.id);
  await ben.sync({ clientId: "ben", update: ben.all() });
  await pages.flush();
  const { versions } = await done("GET", `/${page.id}/history`, "ana");
  assert.ok(versions.every((v) => !v.authors.includes("ben")));
  // Nor does an agent that writes what the page says already leave anything there.
  const same = await pages.replace("ben", page.id, markdownToPage("Other"));
  assert.equal(same, null);
});

test("the history says who wrote what", async () => {
  const page = await create("ana", { title: "Notes", markdown: "First" });
  await (await editor("ben", page.id)).type("Second");
  await hq.server.files.pages.flush();
  const { blame } = await done("GET", `/${page.id}/content`, "ana");
  assert.deepEqual(blame, [[[5, "ana"]], [[6, "ben"]]]);
});

test("deleting most of a file starts a new entry, so it can come back", async () => {
  const { file } = await upload("ana", "a.txt", "0");
  await save("ana", file.id, "a long text that took a while to write");
  await save("ana", file.id, "oops");
  const { versions } = await done("GET", `/${file.id}/history`, "ana");
  assert.equal(versions.length, 3);
});

test("people hear about answers, mentions, sharing and requests", async () => {
  await hq.db.exec("DELETE FROM hq_file_notices");
  const page = await create("ana", { title: "Pay", access: "private" });
  const inbox = async (as) =>
    (await done("GET", "/inbox", as)).notices.map((n) => [n.kind, n.fromId]);
  await done("POST", `/${page.id}/request`, "ben", { message: "Please" });
  await done("POST", `/${page.id}/request`, "ben", { message: "Please" });
  assert.deepEqual(await inbox("ana"), [["request", "ben"]]);
  // The same answer as for a file that is there.
  await done("POST", "/nothing/request", "ben", { message: "Please" });
  // Not told about something they cannot open.
  const say = { text: "Look @ben", mentions: ["ben"] };
  await done("POST", `/${page.id}/comments`, "ana", say);
  assert.deepEqual(await inbox("ben"), []);
  await done("POST", `/${page.id}/people`, "ana", {
    people: { ben: "viewer" },
  });
  await done("POST", `/${page.id}/comments`, "ana", say);
  assert.deepEqual((await inbox("ben")).sort(), [
    ["mention", "ana"],
    ["shared", "ana"],
  ]);
});

test("someone who may only look does not see the history", async () => {
  const page = await create("ana", { title: "Offer", access: "private" });
  await done("POST", `/${page.id}/people`, "ana", {
    people: { ben: "viewer" },
  });
  assert.equal((await files("GET", `/${page.id}/history`, "ben")).status, 403);
});
