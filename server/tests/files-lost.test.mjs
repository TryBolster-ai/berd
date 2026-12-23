import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import * as Y from "yjs";
import { createFiles } from "../files/index.mjs";
import { BlobStoreService } from "../services/blobStore.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* Ways in which something that was written could get lost. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const base64 = (bytes) => Buffer.from(bytes).toString("base64");
const bytesOf = (text) => new Uint8Array(Buffer.from(text, "base64"));

/** Another server on the same database, as while a new version of HQ takes over. */
const anotherServer = (parts = {}) =>
  createFiles({
    db: hq.db,
    blobs: null,
    broadcast: () => {},
    admins: async () => () => false,
    git: { commit: () => ({ commitHash: "abc" }), remove: () => {} },
    ...parts,
  });

/** Someone who writes in a page through one of the servers. When it says that it could
    not take it, they try again, like a browser. */
async function writer(files, who, page) {
  const doc = new Y.Doc();
  const sync = async (body = {}) => {
    const answer = await files.pages.sync(who, page, {
      clientId: who,
      ...body,
    });
    if (answer.update) Y.applyUpdate(doc, bytesOf(answer.update));
    return answer;
  };
  const catchUp = async () => {
    const { known } = await sync({ known: base64(Y.encodeStateVector(doc)) });
    return base64(Y.encodeStateAsUpdate(doc, bytesOf(known)));
  };
  const paragraphs = doc.getXmlFragment("default");
  const change = async (work) => {
    let update;
    doc.once("update", (made) => {
      update = base64(made);
    });
    doc.transact(work);
    try {
      await sync({ update });
    } catch {
      await sync({ update: await catchUp() });
    }
  };
  await sync();
  return {
    type: (text) =>
      change(() => {
        const p = new Y.XmlElement("paragraph");
        p.insert(0, [new Y.XmlText(text)]);
        paragraphs.push([p]);
      }),
    /** Deletes the paragraph that says this. */
    erase: (text) =>
      change(() =>
        paragraphs.delete(
          paragraphs.toArray().findIndex((p) => p.toString().includes(text)),
          1,
        ),
      ),
    read: catchUp,
    text: () => doc.getXmlFragment("default").toString(),
  };
}

/**
 * The database for a server that is killed after a number of statements. From then on
 * nothing it does arrives any more, and a change it was in the middle of is undone.
 */
function killedAfter(statements) {
  const killed = { is: false };
  let left = statements;
  const step = () => {
    if (left === 0) killed.is = true;
    if (killed.is) throw new Error("killed");
    left -= 1;
  };
  const wrap = (on) => ({
    rowLock: on.rowLock,
    ...Object.fromEntries(
      ["queryAll", "queryOne", "exec"].map((name) => [
        name,
        async (...input) => {
          step();
          return on[name](...input);
        },
      ]),
    ),
    transaction: (fn) => on.transaction((tx) => fn(wrap(tx))),
  });
  return { db: wrap(hq.db), killed };
}

const wordsOf = async (files, page) =>
  (await files.pages.markdown(page)).split(/\s+/).filter(Boolean);

test("an old and a new server together lose nothing of a page", async () => {
  const old = anotherServer();
  const next = anotherServer();
  const page = await old.content.create("ana", { kind: "page", title: "Plan" });
  const ana = await writer(old, "ana", page);
  const ben = await writer(next, "ben", page);
  await ana.type("one");
  await ben.type("two");
  await ben.type("three");
  await next.pages.flush();
  // The old one still knows the page from before.
  await ana.type("four");
  await old.pages.flush();
  await ben.type("five");
  await next.pages.flush();

  const last = anotherServer();
  assert.deepEqual((await wordsOf(last, page)).sort(), [
    "five",
    "four",
    "one",
    "three",
    "two",
  ]);
  await ana.read();
  await ben.read();
  assert.equal(ana.text(), ben.text());
  await Promise.all([old, next, last].map((f) => f.stop()));
});

test("a page says the same everywhere, wherever the server died", async (t) => {
  t.mock.method(console, "error", () => {});
  await hq.db.exec(
    `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, member_ids_json)
     VALUES ('lost', 'co/lost', 'v', '', 'main', '', '', 1, 0, '[]') ON CONFLICT(id) DO NOTHING`,
  );
  const git = new Map();
  const healthy = anotherServer({
    git: {
      commit: ({ relPath, content }) => {
        git.set(relPath, content);
        return { commitHash: "abc" };
      },
      remove: ({ relPath }) => git.delete(relPath),
    },
  });
  let isDone = false;
  for (let statements = 0; !isDone; statements++) {
    const path = `doc${statements}.md`;
    const brain = { repoId: "lost", path };
    const page = await healthy.pages.create("ana", {
      title: path,
      markdown: "start",
      trusted: { ownerId: "hq", brain },
    });
    const { db, killed } = killedAfter(statements);
    const dying = anotherServer({
      db,
      git: {
        commit: ({ relPath, content }) => {
          if (killed.is) throw new Error("killed");
          git.set(relPath, content);
          return { commitHash: "abc" };
        },
        remove: () => {},
      },
    });
    const client = new Y.Doc();
    client.getXmlFragment("default").push([new Y.XmlElement("paragraph")]);
    client
      .getXmlFragment("default")
      .get(0)
      .push([new Y.XmlText("later")]);
    const isKept = await dying.pages
      .sync("ben", page, { update: base64(Y.encodeStateAsUpdate(client)) })
      .then(
        () => true,
        () => false,
      );
    await dying.pages.flush().catch(() => {});
    await dying.brain.flush().catch(() => {});
    isDone = !killed.is;

    const next = anotherServer({
      git: {
        commit: ({ relPath, content }) => {
          git.set(relPath, content);
          return { commitHash: "abc" };
        },
        remove: () => {},
      },
    });
    await next.start();
    const says = await next.pages.markdown(page);
    const at = `killed after ${statements} statements`;
    if (isKept) assert.match(says, /later/, at);
    const { body } = await hq.db.queryOne(
      "SELECT body FROM hq_file_text WHERE file_id = ?",
      [page],
    );
    const { doc_json: newest, blame_json: blame } = await hq.db.queryOne(
      "SELECT v.* FROM hq_file_versions v JOIN hq_files f ON f.version_id = v.id WHERE f.id = ?",
      [page],
    );
    for (const place of [body, newest, git.get(path) ?? "start"])
      assert.equal(/later/.test(place), /later/.test(says), at);
    if (/later/.test(says)) assert.match(blame, /"ben"/, at);
    for (const table of ["hq_page_updates", "hq_brain_waiting"])
      assert.deepEqual(await hq.db.queryAll(`SELECT * FROM ${table}`), [], at);
    await next.stop();
  }
  await healthy.stop();
});

test("search finds what was changed right before the server died", async () => {
  const { databases, tree } = hq.server.files;
  const database = await tree.create("ana", { kind: "database" });
  const { db, killed } = killedAfter(Number.POSITIVE_INFINITY);
  await anotherServer({ db }).databases.addRows("ana", database, {
    list: [{ title: "Lighthouse" }],
  });
  // It was waiting for a pause. This is all it leaves behind.
  killed.is = true;
  const next = anotherServer();
  await next.start();
  // Nobody waits for the search when a server starts. Nor when it stops: what is not
  // done by then is for the server after it. This test used to stop it at once, and
  // failed one time in four on Postgres.
  let found = "";
  for (let tries = 0; !found && tries < 100; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    found = await hq.server.files.search.text(database);
  }
  await next.stop();
  assert.match(found, /Lighthouse/);
  await databases.flush();
});

test("rows are there once, wherever the server died and was asked again", async () => {
  const healthy = anotherServer();
  let isDone = false;
  for (let statements = 0; !isDone; statements += 3) {
    const database = await healthy.tree.create("ana", { kind: "database" });
    const { db, killed } = killedAfter(statements);
    const dying = anotherServer({ db });
    const asked = {
      list: ["a", "b", "c"].map((title) => ({ title })),
      key: `ana:${statements}`,
    };
    await dying.databases.addRows("ana", database, asked).catch(() => {});
    isDone = !killed.is;
    const next = anotherServer();
    const made = await next.databases.addRows("ana", database, asked);
    const rows = await next.databases.loader.rows(database);
    assert.deepEqual(
      rows.map((r) => r.title),
      ["a", "b", "c"],
      `killed after ${statements} statements`,
    );
    assert.deepEqual(
      made,
      rows.map((r) => r.id),
    );
    await next.databases.flush();
  }
});

test("many changes at the same moment do not stop HQ", async () => {
  const files = hq.server.files;
  const database = await files.tree.create("ana", { kind: "database" });
  const list = Array.from({ length: 24 }, (_, i) => ({ title: `${i}` }));
  const rows = await files.databases.addRows("ana", database, { list });
  // More than there are connections to Postgres. Each held one and waited for another.
  const all = Promise.all(
    rows.map((id) =>
      files.databases.changeRows("ana", database, [{ id, title: "new" }]),
    ),
  );
  let timer;
  const isDone = await Promise.race([
    all.then(() => true),
    new Promise((resolve) => {
      timer = setTimeout(resolve, 60_000, false);
    }),
  ]);
  clearTimeout(timer);
  assert.ok(isDone);
  await files.databases.flush();
});

/* The store for bytes, which can fail before or after it did something. */
const bytesIn = (blobs, more = {}) => {
  let count = 0;
  return {
    async putBlob({ contentBuffer }) {
      count += 1;
      const id = `blob${count}`;
      blobs.set(id, contentBuffer);
      return { id };
    },
    getBlob: async (id) => (blobs.has(id) ? { data: blobs.get(id) } : null),
    deleteBlob: async (id) => blobs.delete(id),
    ...more,
  };
};
const textIn = async (files, id, version) =>
  (await files.content.read("ana", id, version)).data.toString();
const note = (files, text) =>
  files.content.upload(
    "ana",
    { name: "note.txt", mime: "text/plain", parentId: null },
    Buffer.from(text),
  );

test("a save that went through keeps its content, also when it looks failed", async (t) => {
  t.mock.method(console, "error", () => {});
  const blobs = new Map();
  let isBroken = false;
  const files = anotherServer({
    blobs: bytesIn(blobs),
    db: new Proxy(hq.db, {
      get(db, name) {
        if (name !== "transaction") return Reflect.get(db, name).bind?.(db);
        return async (work) => {
          const out = await db.transaction(work);
          if (isBroken) throw new Error("Connection terminated unexpectedly");
          return out;
        };
      },
    }),
  });
  const id = await note(files, "one");
  isBroken = true;
  const { rev } = await files.tree.get("ana", id);
  await assert.rejects(
    files.content.save("ana", id, Buffer.from("two"), { rev }),
  );
  isBroken = false;
  assert.equal(await textIn(files, id), "two");
});

test("going back to the newest version while it is saved again", async () => {
  const blobs = new Map();
  let meanwhile = null;
  const files = anotherServer({
    blobs: bytesIn(blobs),
    db: new Proxy(hq.db, {
      get(db, name) {
        const own = Reflect.get(db, name);
        if (name !== "transaction") return own.bind?.(db) ?? own;
        return async (work) => {
          const first = meanwhile;
          meanwhile = null;
          await first?.();
          return db.transaction(work);
        };
      },
    }),
  });
  const id = await note(files, "one");
  // One server does the two one after the other. While a release goes out there are two.
  const other = anotherServer({ blobs: bytesIn(blobs) });
  const save = (text) =>
    other.content.save("ana", id, Buffer.from(text), { rev: null });
  await save("two");
  const newest = (await files.tree.get("ana", id)).versionId;
  meanwhile = () => save("three");
  await files.content.restore("ana", id, newest);
  for (const { id: version } of (await files.history.list("ana", id)).versions)
    assert.ok(await textIn(files, id, version));
});

test("trouble inside HQ is not answered like a mistake", async (t) => {
  t.mock.method(console, "error", () => {});
  const upload = () =>
    hq.call("POST", "/files/upload?name=a.txt", { as: "ana", raw: "hello" });
  const { id } = (await upload()).body.file;

  // The disk is full, or what stands for it on the internet does not answer.
  const { getS3Config } = BlobStoreService.prototype;
  t.mock.method(BlobStoreService.prototype, "getS3Config", async () => {
    throw new Error("S3 said: secret-bucket");
  });
  const saved = await hq.call("PUT", `/files/${id}/content`, {
    as: "ana",
    raw: "more",
  });
  assert.equal(saved.status, 503);
  assert.doesNotMatch(saved.body.error, /secret/);
  BlobStoreService.prototype.getS3Config = getS3Config;

  t.mock.method(hq.server.files.content, "send", async () => {
    throw new TypeError("x is not a function");
  });
  const read = await hq.call("GET", `/files/${id}/content`, { as: "ana" });
  assert.equal(read.status, 500);
  assert.doesNotMatch(read.body.error, /function/);
});

test("what is too large is refused, and not taken for a lost connection", async () => {
  const id = await hq.server.files.content.create("ana", { kind: "page" });
  const { status, body } = await hq.call("POST", `/files/${id}/sync`, {
    as: "ana",
    raw: Buffer.alloc(17 * 1024 * 1024, "a"),
  });
  assert.equal(status, 413);
  assert.match(body.error, /at most 16 MB/);
});

/** What every entry in the history of a page says, the oldest first. */
const entries = async (page) =>
  (
    await hq.db.queryAll(
      "SELECT doc_json FROM hq_file_versions WHERE file_id = ? ORDER BY seq",
      [page],
    )
  ).map((v) => v.doc_json);
const SENTENCE = "The roof has to be done before the first snow falls.";

test("the history has what someone deleted a minute after it was written", async () => {
  const files = hq.server.files;
  const page = await files.pages.create("ana", {
    title: "Plan",
    markdown: "A long text that stays. ".repeat(40),
  });
  const ana = await writer(files, "ana", page);
  const ben = await writer(files, "ben", page);
  await ana.type(SENTENCE);
  await files.pages.flush();
  await ben.read();
  await ben.type("Yes.");
  await files.pages.flush();
  assert.equal((await entries(page)).length, 2, "still the same stretch");

  await ben.erase(SENTENCE);
  await files.pages.flush();
  const all = await entries(page);
  assert.ok(!all.at(-1).includes(SENTENCE));
  assert.ok(all.at(-2).includes(SENTENCE));

  // Correcting a word does not make an entry of its own.
  await ben.erase("Yes.");
  await files.pages.flush();
  assert.equal((await entries(page)).length, all.length);
});

test("two people who save a text file after each other have an entry each", async () => {
  const id = await note(hq.server.files, "one");
  const save = (as, text) =>
    hq.server.files.content.save(as, id, Buffer.from(text), { rev: null });
  await save("ana", "one two");
  await save("ana", "one two three");
  await save("ben", "one, three");
  const { versions } = await hq.server.files.history.list("ana", id);
  assert.deepEqual(
    versions.map((v) => [v.kind, v.authors]),
    [
      ["edit", ["ben"]],
      ["edit", ["ana"]],
      ["upload", ["ana"]],
    ],
  );
  assert.equal(
    await textIn(hq.server.files, id, versions[1].id),
    "one two three",
  );
});

test("an answer to a thread that is deleted right then is refused or there", async () => {
  const { comments, pages } = hq.server.files;
  const page = await pages.create("ana", { title: "Plan", access: "public" });
  for (let i = 0; i < 20; i++) {
    const { id } = await comments.add("ana", page, { text: "Look" });
    const [, answer] = await Promise.allSettled([
      comments.remove("ana", page, id),
      comments.add("ben", page, { threadId: id, text: "I did" }),
    ]);
    const left = await comments.list("ana", page);
    // Nobody ever sees an answer without its thread. Refused, it is in their box again.
    assert.deepEqual(left, [], answer.status);
  }
});

test("words that are too many are refused, and not cut off", async () => {
  const page = await hq.server.files.pages.create("ana", { title: "Plan" });
  const said = await hq.call("POST", `/files/${page}/comments`, {
    as: "ana",
    body: { text: "a".repeat(10_001) },
  });
  assert.equal(said.status, 400);
  assert.match(said.body.error, /10,000 letters/);

  const { databases, tree } = hq.server.files;
  const database = await tree.create("ana", { kind: "database" });
  await databases.changeStructure("ana", database, [
    { do: "column.add", column: { id: "note", name: "Note", type: "text" } },
  ]);
  const add = (note) =>
    databases.addRows("ana", database, { list: [{ values: { note } }] });
  await add("a".repeat(20_000));
  await assert.rejects(add("a".repeat(20_001)), /"Note" can hold 20,000/);
  await databases.flush();
});
