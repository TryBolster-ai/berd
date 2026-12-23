import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { readPicture } from "../files/previews/picture.mjs";
import { clearFiles, startServer } from "./helpers.mjs";

/* What files look like in the grid of the Drive: who may see it, who may say it, and
   that it never shows something else than what is in the file. */

let hq;
before(async () => {
  hq = await startServer();
  await hq.join("cleo");
});
beforeEach(async () => {
  await clearFiles(hq.db);
  await hq.db.exec("DELETE FROM hq_file_previews");
  await hq.db.exec("DELETE FROM blob_objects");
});
after(() => hq.close());

/** The start of a picture that says how large it is, which is all HQ reads of one. */
const webp = (width = 440, height = 293, { kind = "VP8 ", flags = 0 } = {}) => {
  const bytes = Buffer.alloc(40);
  bytes.write("RIFF", 0);
  bytes.write("WEBP", 8);
  bytes.write(kind, 12);
  if (kind === "VP8 ") {
    bytes.writeUInt16LE(width, 26);
    bytes.writeUInt16LE(height, 28);
  } else if (kind === "VP8L")
    bytes.writeUInt32LE((width - 1) | ((height - 1) << 14), 21);
  else {
    bytes[20] = flags;
    bytes.writeUIntLE(width - 1, 24, 3);
    bytes.writeUIntLE(height - 1, 27, 3);
  }
  return bytes;
};
const jpeg = (width, height) =>
  Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    4,
    0,
    0,
    0xff,
    0xc0,
    0,
    11,
    8,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    1,
    1,
    0x11,
    0,
  ]);

const ask = async (as, method, path, body) => {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(`${hq.base}/files${path}`, {
    method,
    headers: { Authorization: `Bearer ${hq.tokens[as]}` },
    body: raw || body === undefined ? body : JSON.stringify(body),
  });
  const data = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get("content-type");
  return {
    status: res.status,
    type,
    data,
    cache: res.headers.get("cache-control"),
    body: type.startsWith("application/json") ? JSON.parse(data) : null,
  };
};
const done = async (...args) => {
  const res = await ask(...args);
  assert.equal(res.status, 200, `${args[1]} ${args[2]}: ${res.data}`);
  return res.body;
};
const upload = async (name, data = Buffer.from("bytes"), more = "") =>
  (await done("ana", "POST", `/upload?name=${name}${more}`, data)).file;
const now = async (id, as = "ana") => (await done(as, "GET", `/${id}`)).file;
const give = (as, file, picture = webp()) =>
  ask(as, "PUT", `/${file.id}/preview?rev=${file.rev}`, picture);
const see = (as, file) => ask(as, "GET", `/${file.id}/preview`);
const blobs = async () =>
  (await hq.db.queryAll("SELECT id FROM blob_objects")).length;

test("whoever may open a file sees its picture, and nobody else", async () => {
  const file = await upload("Plan.pdf", undefined, "&access=private");
  await done("ana", "POST", `/${file.id}/people`, {
    people: { ben: "viewer" },
  });
  assert.equal(file.preview, null);
  assert.equal((await see("ben", file)).body.preview, null);

  // Someone who may only look cannot say what it looks like.
  assert.equal((await give("ben", file)).status, 403);
  assert.equal((await give("cleo", file)).status, 404);
  assert.equal((await now(file.id)).preview, null);

  const listening = await hq.listen("ben");
  const outside = await hq.listen("cleo");
  assert.equal((await give("ana", file)).status, 200);
  assert.match(
    await listening.stop(),
    new RegExp(`file_changed\\n.*${file.id}`),
  );
  assert.ok(!(await outside.stop()).includes(file.id));

  const seen = await see("ben", file);
  assert.equal(seen.type, "image/webp");
  assert.deepEqual(seen.data, webp());
  assert.equal((await see("cleo", file)).status, 404);
  const { preview, rev } = await now(file.id, "ben");
  assert.ok(preview);
  assert.equal(rev, file.rev);
  const list = await done("ben", "GET", "");
  assert.equal(list.files.find((f) => f.id === file.id).preview, preview);

  // Kept by the browser only under the name it has now.
  assert.equal(seen.cache, "private, no-store");
  const named = await ask("ben", "GET", `/${file.id}/preview?as=${preview}`);
  assert.match(named.cache, /^private, max-age=\d+, immutable$/);

  // And not by the general way to a stored file.
  const res = await fetch(`${hq.base}/blobs/${preview}`, {
    headers: { Authorization: `Bearer ${hq.tokens.ben}` },
  });
  assert.notEqual(res.status, 200);
});

test("only a small still picture is taken", async () => {
  const file = await upload("Plan.pdf");
  const many = Buffer.concat([webp(), Buffer.alloc(70_000)]);
  for (const bad of [
    Buffer.from("<svg onload='alert(1)'/>"),
    Buffer.alloc(0),
    webp().subarray(0, 20),
    webp(16_000, 16_000),
    webp(9_000, 300, { kind: "VP8X" }),
    webp(300, 300, { kind: "VP8X", flags: 2 }),
    jpeg(300, 60_000),
    many,
  ]) {
    const res = await give("ana", file, bad);
    assert.equal(res.status, 400, bad.subarray(0, 20).toString("latin1"));
    assert.match(res.body.error, /small/);
  }
  assert.equal(await blobs(), 1);
  assert.deepEqual(readPicture(jpeg(440, 293)), {
    mime: "image/jpeg",
    width: 440,
    height: 293,
  });
  for (const kind of ["VP8 ", "VP8L", "VP8X"])
    assert.deepEqual(readPicture(webp(440, 293, { kind })), {
      mime: "image/webp",
      width: 440,
      height: 293,
    });
  // What a page or a text file says is not up to a browser.
  const text = await upload("notes.txt");
  assert.equal((await give("ana", text)).status, 400);
});

test("the first picture stays until the file changes", async () => {
  const file = await upload("Plan.pdf");
  await give("ana", file);
  const { preview } = await now(file.id);
  const before = await blobs();
  assert.equal((await give("ben", file, webp(100, 100))).status, 200);
  assert.equal((await now(file.id)).preview, preview);
  assert.equal(await blobs(), before);
});

test("a picture never outlives what it shows", async () => {
  const first = await upload("Plan.pdf", Buffer.from("one"));
  await give("ana", first);
  const { preview } = await now(first.id);

  const { file: second } = await done(
    "ana",
    "PUT",
    `/${first.id}/content?rev=${first.rev}&kind=upload`,
    Buffer.from("two"),
  );
  assert.equal(second.preview, null);
  assert.equal((await see("ana", first)).body.preview, null);
  // Drawn from what was there before.
  assert.equal((await give("ana", first)).status, 409);
  assert.equal((await now(first.id)).preview, null);
  await give("ana", second, webp(200, 200));
  assert.notEqual((await now(first.id)).preview, preview);

  // Going back brings its picture back, without anyone drawing it again.
  const { versions } = await done("ana", "GET", `/${first.id}/history`);
  const old = versions.find((v) => v.seq === 1);
  await done("ana", "POST", `/${first.id}/history/${old.id}/restore`);
  assert.equal((await now(first.id)).preview, preview);
  assert.deepEqual((await see("ana", first)).data, webp());
});

test("editing for a while keeps no old pictures", async () => {
  let file = await upload("Plan.pdf", Buffer.from("one"));
  for (const text of ["two", "three", "four"]) {
    ({ file } = await done(
      "ana",
      "PUT",
      `/${file.id}/content?rev=${file.rev}`,
      Buffer.from(text),
    ));
    assert.equal((await give("ana", file)).status, 200);
  }
  const rows = await hq.db.queryAll("SELECT * FROM hq_file_previews");
  assert.equal(rows.length, 1);
  // The upload, what it is now, and its picture.
  assert.equal(await blobs(), 3);
});

test("a copy looks the same, also when the first one is gone", async () => {
  const file = await upload("Plan.pdf");
  await give("ana", file);
  const { file: copy } = await done("ana", "POST", `/${file.id}/copy`, {});
  assert.equal(copy.preview, (await now(file.id)).preview);

  await done("ana", "POST", `/${file.id}/trash`);
  assert.equal((await see("ana", file)).type, "image/webp");
  await done("ana", "DELETE", `/${file.id}`);
  assert.equal((await see("ana", copy)).type, "image/webp");

  await done("ana", "POST", `/${copy.id}/trash`);
  await done("ana", "DELETE", `/${copy.id}`);
  assert.equal(await blobs(), 0);
  assert.deepEqual(await hq.db.queryAll("SELECT * FROM hq_file_previews"), []);
});

test("a page is shown by its first lines", async () => {
  const picture = await upload("Roof.png");
  const secret = (
    await done("ana", "POST", "", {
      kind: "page",
      title: "Severance",
      access: "private",
    })
  ).file;
  const { file } = await done("ana", "POST", "", {
    kind: "page",
    title: "Plan",
    markdown: `# Goals **now**

First we [ask](https://a.b) [@Ann](mention:person/u1).

- One
  - Two
- [ ] Three

1. A
2. B

> Said

| Job | Price |
| - | - |
| Roof | 12 |

![](hq-file:${picture.id})

::page{id="${secret.id}"}

\`\`\`js
  let a;
\`\`\`

---

:::details[More]
Hidden
:::
`,
  });
  const { body } = await see("ben", file);
  assert.deepEqual(
    body.lines.map(({ look, mark, done, text, cells, id }) =>
      [look, mark, done, text ?? cells ?? id].filter((x) => x !== undefined),
    ),
    [
      ["heading", "Goals now"],
      ["text", "First we ask @Ann."],
      ["item", "•", "One"],
      ["item", "•", "Two"],
      ["item", false, "Three"],
      ["item", "1.", "A"],
      ["item", "2.", "B"],
      ["quote", "Said"],
      ["cells", ["Job", "Price"]],
      ["cells", ["Roof", "12"]],
      ["picture", picture.id],
      ["file", secret.id],
      ["code", "  let a;"],
      ["rule"],
      ["item", "▸", "More"],
    ],
  );
  // What a page in it is called is for those who may open that one.
  assert.ok(!JSON.stringify(body).includes("Severance"));

  const long = await done("ana", "POST", "", {
    kind: "page",
    markdown: `${"word ".repeat(9_000)}\n\n`.repeat(20),
  });
  assert.ok((await see("ben", long.file)).data.length < 5_000);
});

test("a text file is shown by its first bytes", async () => {
  const file = await upload("log.txt", Buffer.from("line\n".repeat(5_000)));
  const seen = await see("ben", file);
  assert.equal(seen.data.length, 3_000);
  assert.ok(seen.data.toString().startsWith("line\nline"));
  const table = await upload("prices.csv", Buffer.from("a,b\n1,2"));
  assert.equal((await see("ben", table)).data.toString(), "a,b\n1,2");
  const empty = await upload("empty.txt", Buffer.alloc(0));
  assert.equal((await see("ben", empty)).data.length, 0);
});
