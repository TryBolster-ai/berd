import assert from "node:assert/strict";
import net from "node:net";
import { after, before, beforeEach, test } from "node:test";
import * as Y from "yjs";
import { clearFiles, startServer } from "./helpers.mjs";
import { worked } from "./timing.mjs";

/* Files and requests made to do harm: to run with someone's sign-in, to be sent as
   something else than they are, or to make HQ stand still for everyone. */

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());
beforeEach(() => clearFiles(hq.db));

const signedIn = (as) => ({ Authorization: `Bearer ${hq.tokens[as]}` });
const upload = async (name, data, as = "ben") => {
  const res = await fetch(
    `${hq.base}/files/upload?name=${encodeURIComponent(name)}`,
    { method: "POST", headers: signedIn(as), body: data },
  );
  const body = await res.json();
  assert.equal(res.status, 200, body.error);
  return body.file;
};
const create = (body, as = "ben") => hq.call("POST", "/files", { as, body });
const contentOf = (id, as = "ben") =>
  fetch(`${hq.base}/files/${id}/content`, { headers: signedIn(as) });

const markdownOf = async (id) =>
  (await hq.call("GET", `/files/${id}/markdown`, { as: "ben" })).body.markdown;

/** The longest that the server worked without a look at anything else, during `work`. */
async function longestPause(work) {
  let last = worked();
  let longest = 0;
  const beat = () => {
    const now = worked();
    longest = Math.max(longest, now - last);
    last = now;
  };
  const heart = setInterval(beat, 5);
  const result = await work();
  beat();
  clearInterval(heart);
  return { longest, result };
}

const SCRIPT = "<script>steal(localStorage)</script>";

test("nothing that people upload can run in a browser as HQ", async () => {
  for (const name of [
    "a.html",
    "a.htm",
    "a.xhtml",
    "a.svg",
    "a.xml",
    "a.js",
    "a.mjs",
    "a.css",
    "a.pdf",
    "a.png",
    "a.mp4",
    "a.docx",
    "a.unknown",
    "a.swf",
    "a.hta",
    "a.webmanifest",
    "html",
  ]) {
    const file = await upload(name, SCRIPT);
    const { headers } = await contentOf(file.id);
    const type = headers.get("content-type");
    assert.doesNotMatch(type, /html|javascript|css|manifest/, name);
    assert.equal(headers.get("x-content-type-options"), "nosniff", name);
    assert.match(headers.get("content-security-policy"), /sandbox/, name);
    assert.doesNotMatch(headers.get("content-security-policy"), /allow-/, name);
    // These run scripts by themselves, when a browser shows them on their own.
    if (/svg|xml/.test(type))
      assert.match(headers.get("content-disposition"), /^attachment/, name);
  }
});

test("a name is only ever a name", async () => {
  const names = [
    '"><img src=x onerror=alert(1)>.txt',
    "a\r\nSet-Cookie: x=y\r\n\r\n<script>.txt",
    "../../../etc/passwd.txt",
    "..\\..\\windows.txt",
    "\u202Egnp.exe.txt",
    "'; DROP TABLE hq_files; --.txt",
    "%2e%2e%2f%00.txt",
    `${"long ".repeat(200)}.txt`,
    "🧾 Rechnung für Zoë.txt",
    ".txt",
    "",
  ];
  for (const name of names) {
    const file = await upload(name, "Fine");
    assert.doesNotMatch(file.title, /[\r\n/\\]/, name);
    assert.ok(file.title.length <= 300);
    const res = await contentOf(file.id);
    assert.equal(await res.text(), "Fine");
    assert.equal(res.headers.get("set-cookie"), null);
    assert.doesNotMatch(
      res.headers.get("content-disposition"),
      /[\r\n/\\]|\.\.%2f/i,
    );
  }
  assert.equal(
    (await hq.call("GET", "/files", { as: "ben" })).body.files.length,
    names.length,
  );
});

test("addresses that are none do not stop the server", async () => {
  const { port } = hq.server.address();
  const said = (path) =>
    new Promise((resolve) => {
      const socket = net.connect(port, "127.0.0.1", () =>
        socket.write(
          `GET ${path} HTTP/1.1\r\nHost: hq\r\nConnection: close\r\n\r\n`,
        ),
      );
      let text = "";
      socket.on("data", (d) => {
        text += d;
      });
      socket.on("close", () => resolve(text.split("\r\n")[0]));
    });
  // Without a sign-in, which nobody had to have for this.
  for (const path of ["//", "http://[", "///x", "/api/v1/files/%", "/%"])
    assert.match(await said(path), /^HTTP\/1\.1 [2-4]\d\d/, path);
  assert.equal((await hq.call("GET", "/files", { as: "ben" })).status, 200);
});

test("Markdown made to take minutes stops nobody else", async () => {
  const bombs = {
    stars: "*a ".repeat(60_000),
    lists: Array.from(
      { length: 1_500 },
      (_, i) => `${" ".repeat(i * 2)}- a`,
    ).join("\n"),
    quotes: "> ".repeat(20_000),
  };
  // As a file it is kept, like anything else that HQ cannot read.
  const files = await longestPause(() =>
    Promise.all(
      Object.entries(bombs).map(([name, text]) => upload(`${name}.md`, text)),
    ),
  );
  assert.ok(files.longest < 1_500, `everyone waited for ${files.longest} ms`);
  for (const file of files.result) {
    assert.deepEqual([file.kind, file.ext], ["text", "md"]);
    assert.equal(
      await (await contentOf(file.id)).text(),
      bombs[file.title],
      file.title,
    );
  }
  const made = await create({ kind: "page", markdown: bombs.quotes });
  assert.equal(made.status, 400);
  assert.match(made.body.error, /cannot be a page/);
});

test("Markdown as long as a library is kept as the text it is", async () => {
  const text = "All work and no play makes a dull page.\n\n".repeat(40_000);
  const { longest, result } = await longestPause(() => upload("All.md", text));
  assert.equal(result.kind, "text");
  assert.ok(longest < 1_500, `${longest} ms`);
  const page = await upload("Some.md", text.slice(0, 40_000));
  assert.equal(page.kind, "page");
  assert.equal(page.title, "Some");
});

test("a file of no kind that HQ knows is not made", async () => {
  for (const kind of ["constructor", "__proto__", "toString", "text", {}, 5]) {
    const { status, body } = await create({ kind });
    assert.deepEqual(
      [status, body.error],
      [400, "HQ cannot make that kind of file"],
      String(kind),
    );
  }
});

/** A change to a page as nobody's editor would send it. */
const handmade = (make) => {
  const doc = new Y.Doc();
  make(doc.getXmlFragment("default"));
  return Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
};
const block = (name, settings) => {
  const el = new Y.XmlElement(name);
  for (const [k, v] of Object.entries(settings)) el.setAttribute(k, v);
  el.insert(0, [new Y.XmlText("x")]);
  return el;
};

test("a change made by hand cannot spoil a page for everyone", async () => {
  const { file } = (await create({ kind: "page", markdown: "Words" })).body;
  const send = (make) =>
    hq.call("POST", `/files/${file.id}/sync`, {
      as: "ben",
      body: { clientId: "c", update: handmade(make) },
    });
  for (const [say, make] of Object.entries({
    "a heading that is all signs": (page) =>
      page.insert(0, [block("heading", { level: 500_000_000 })]),
    "a heading of less than nothing": (page) =>
      page.insert(0, [block("heading", { level: -1 })]),
    "a cell wider than a screen": (page) =>
      page.insert(0, [block("tableCell", { colspan: 1_000_000_000 })]),
    // Nobody could read the page after these.
    "a cell with a width that is a word": (page) =>
      page.insert(0, [block("tableCell", { colwidth: "wide" })]),
    "a cell with widths that are none": (page) =>
      page.insert(0, [block("tableCell", { colwidth: [null, -5] })]),
    "a cell a light year wide": (page) =>
      page.insert(0, [block("tableCell", { colwidth: [1e99] })]),
    "words in no paragraph": (page) => page.insert(0, [new Y.XmlText("x")]),
  })) {
    const { status, body } = await send(make);
    assert.deepEqual(
      [status, body.error],
      [400, "A page cannot hold that"],
      say,
    );
    assert.equal(await markdownOf(file.id), "Words", say);
  }
  const doc = {
    type: "doc",
    content: [{ type: "heading", attrs: { level: 500_000_000 } }],
  };
  assert.equal((await create({ kind: "page", doc })).status, 400);
  // What any editor sends is taken as before.
  const { status } = await send((page) =>
    page.insert(0, [block("heading", { level: 2 })]),
  );
  assert.equal(status, 200);
  assert.match(await markdownOf(file.id), /^## x$/m);
});

test("a request that is no request is answered with what is wrong with it", async () => {
  const { file } = (await create({ kind: "page", title: "Plan" })).body;
  const table = (await create({ kind: "database", title: "Jobs" })).body.file;
  const at = `/files/${file.id}`;
  const rows = `/files/${table.id}/database`;
  for (const [method, path] of [
    ["POST", "/files"],
    ["PATCH", at],
    ["POST", `${at}/people`],
    ["POST", `${at}/comments`],
    ["POST", `${at}/sync`],
    ["POST", `${at}/presence`],
    ["POST", `${at}/agent`],
    ["POST", `${at}/suggest`],
    ["POST", rows],
    ["PATCH", `${rows}/rows`],
  ])
    for (const body of [null, 3, "words", true, [], [null]]) {
      const res = await hq.call(method, path, { as: "ben", body });
      const say = `${method} ${path} ${JSON.stringify(body)}`;
      assert.equal(res.status, 400, say);
      assert.match(res.body.error, /^HQ expected/, say);
    }
  for (const [method, path, body] of [
    ["POST", "/files", { kind: "page", icon: {} }],
    ["PATCH", at, { cover: [] }],
    ["PATCH", `${rows}/rows`, { rows: [null] }],
    ["POST", `${rows}/trash`, { ids: 3 }],
    ["POST", `${rows}/duplicate`, { ids: "all" }],
    ...[3, [], {}, { type: "doc", content: 3 }].map((doc) => [
      "POST",
      "/files",
      { kind: "page", doc },
    ]),
  ]) {
    const res = await hq.call(method, path, { as: "ben", body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const cell = (colwidth) => ({
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                attrs: { colwidth },
                content: [{ type: "paragraph" }],
              },
            ],
          },
        ],
      },
    ],
  });
  for (const width of ["wide", 3, [null], [-1], [{}], [1e99]])
    assert.equal(
      (await create({ kind: "page", doc: cell(width) })).status,
      400,
      JSON.stringify(width),
    );
  for (const width of [null, [120], [0]])
    assert.equal(
      (await create({ kind: "page", doc: cell(width) })).status,
      200,
      JSON.stringify(width),
    );
});

test("slow formulas in many rows do not keep everyone waiting", async () => {
  const { file } = (await create({ kind: "database", title: "Slow" })).body;
  const post = async (path, body) => {
    const res = await hq.call("POST", `/files/${file.id}/database${path}`, {
      as: "ben",
      body,
    });
    assert.equal(res.status, 200, res.body.error);
  };
  const slow =
    'sum(map(split(repeat("a,", 200), ","), length(repeat("a", 9000))))';
  await post("", {
    changes: ["One", "Two", "Three", "Four"].map((name) => ({
      do: "column.add",
      column: { name, type: "formula", formula: slow },
    })),
  });
  await post("/rows", {
    rows: Array.from({ length: 1_500 }, (_, i) => ({ title: `Row ${i}` })),
  });
  const { longest, result } = await longestPause(() =>
    hq.call("GET", `/files/${file.id}/markdown`, { as: "ben" }),
  );
  assert.ok(longest < 3_000, `${longest} ms`);
  // Those there was time for are right, and the rest say what is wrong.
  assert.match(result.body.markdown, /\| Row 0 \| {2}\| 1,809,000 \|/);
  assert.match(result.body.markdown, /\| Row 1499 \| {2}\| {2}\|/);
  assert.match(result.body.markdown, /too much to work out\.$/);
});
