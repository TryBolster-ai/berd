import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import zlib from "node:zlib";
import { fetchArchive } from "../build/archive.mjs";
import { isTaken } from "../build/contents.mjs";
import { createFolder } from "../build/folder.mjs";
import { checkFont, redirectFonts } from "../build/fonts.mjs";
import { PATCHES, patched } from "../build/patches.mjs";
import { tidyUp } from "../build/prepare.mjs";
import { openZip } from "../build/unzip.mjs";

/* The build takes a gigabyte by others from the internet. It must not write outside its
   folder, not go on with something it does not know, and give the same result twice. */

const LINK = 0o120777;

/** A zip with these files, as somebody with bad intentions would write it. */
function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const { name, text, mode = 0o100644, crc } of files) {
    const data = Buffer.from(text);
    const packed = zlib.deflateRawSync(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(Buffer.byteLength(name), 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc ?? zlib.crc32(data), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE((mode << 16) >>> 0, 38);
    entry.writeUInt32LE(at, 42);
    parts.push(head, Buffer.from(name), packed);
    list.push(entry, Buffer.from(name));
    at += 30 + Buffer.byteLength(name) + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(Buffer.concat(list).length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-office-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return dir;
}

async function open(t, files) {
  const file = path.join(scratch(t), "test.zip");
  fs.writeFileSync(file, zip(files));
  const opened = await openZip(file);
  t.after(opened.close);
  return opened;
}

test("a zip is read as it was packed", async (t) => {
  const { entries, read } = await open(t, [
    { name: "a/", text: "" },
    { name: "a/one.js", text: "one" },
    { name: "empty.txt", text: "" },
  ]);
  assert.deepEqual(
    entries.map((e) => e.name),
    ["a/one.js", "empty.txt"],
  );
  assert.equal(String(await read(entries[0])), "one");
  assert.equal(String(await read(entries[1])), "");
});

test("a zip that would write somewhere else stops the build", async (t) => {
  for (const name of ["../up.js", "a/../../up.js", "/etc/x", "a\\b", "C:x"])
    await assert.rejects(open(t, [{ name, text: "x" }]), /bad name/, name);
  await assert.rejects(
    open(t, [{ name: "link", text: "/etc/passwd", mode: LINK }]),
    /is a link/,
  );
  await assert.rejects(
    open(t, [
      { name: "a", text: "1" },
      { name: "a", text: "2" },
    ]),
    /twice/,
  );
});

test("a damaged file in a zip stops the build", async (t) => {
  const { entries, read } = await open(t, [{ name: "a", text: "one", crc: 1 }]);
  await assert.rejects(read(entries[0]), /damaged/);
});

test("a patch that finds something else than expected says what it was for", () => {
  const [{ files, find, why }] = PATCHES;
  assert.throws(
    () => patched(files[0], `${find}${find}`),
    (err) => err.message.includes(why) && err.message.includes(files[0]),
  );
  assert.throws(() => patched(files[0], "something new"), /found 0 times/);
});

test("a patch finds its place across a line break", () => {
  const { files, find, replace } = PATCHES.at(-1);
  const others = PATCHES.filter((p) => p.files.includes(files[0])).slice(0, -1);
  const before = others.map((p) => p.find).join(" ");
  const cut = `${find.slice(0, 9)}\n${find.slice(9)}`;
  assert.ok(patched(files[0], `${before} ${cut}`).endsWith(replace));
});

test("space around lines that is a part of their height is saved as that", () => {
  const { find, replace } = PATCHES.find((p) => p.find.includes("spacing.Bef"));
  const saved = (text, spacing) => {
    const said = [];
    const oThis = { _WriteInt1: (...what) => said.push(what) };
    new Function("spacing", "oThis", `let _value;${text}`)(spacing, oThis);
    return said;
  };
  const part = { Before: 0, BeforePct: 20_000 };
  assert.deepEqual(saved(find, part), [[1, 0]], "what the editors do");
  assert.deepEqual(saved(replace, part), [[0, 20_000]]);
  const points = { Before: 0.00352777778 * 600.5 };
  assert.deepEqual(saved(replace, points), saved(find, points));
});

test("a font whose licence nobody has read stops the build", () => {
  assert.throws(
    () => checkFont("Unknown-Regular.ttf", Buffer.alloc(200)),
    /licence of the font Unknown-Regular.ttf/,
  );
  assert.equal(checkFont("arial.ttf", Buffer.alloc(0)), false);
  assert.equal(checkFont("CalibriB.ttf", Buffer.alloc(0)), false);
});

test("a list of fonts in a new form stops the build", () => {
  assert.throws(() => redirectFonts("something new"), /not as expected/);
});

test("manuals, other languages and macros stay behind", () => {
  const app = "web-apps/apps/documenteditor";
  assert.ok(isTaken(`${app}/main/app.js`));
  assert.ok(isTaken(`${app}/main/locale/en.json`));
  assert.ok(isTaken("dictionaries/en_US/en_US.dic"));
  assert.ok(!isTaken("dictionaries/de_DE/de_DE.dic"));
  assert.ok(!isTaken(`${app}/main/locale/de.json.br`));
  assert.ok(!isTaken(`${app}/mobile/app.js`));
  assert.ok(!isTaken(`${app}/main/resources/help/en/a.html`));
  assert.ok(!isTaken("web-apps/vendor/monaco/a.js"));
});

/** Waits until something of a download is on the disk. */
async function partIn(cache) {
  const isThere = (name) =>
    name.endsWith(".part") && fs.statSync(path.join(cache, name)).size > 0;
  while (!fs.readdirSync(cache).some(isThere)) await setTimeout(5);
}

/** A server that has one archive, and hangs up in the middle of it as often as told. It
    hangs up when a part has been written down, not when a part has been sent: on a busy
    computer the connection can be gone before anything was, and then there is no place to
    go on from. */
async function archiveServer(
  t,
  { breaks = 0, knowsRanges = true, status } = {},
) {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "office-cache-"));
  const bytes = Buffer.alloc(300_000, "berd");
  const asked = [];
  const server = http.createServer((req, res) => {
    const { range } = req.headers;
    asked.push(range);
    if (status) return res.writeHead(status).end();
    const from = knowsRanges ? Number(range?.match(/\d+/)?.[0] ?? 0) : 0;
    const rest = bytes.subarray(from);
    res.writeHead(from ? 206 : 200, { "content-length": rest.length });
    if (asked.length > breaks) return res.end(rest);
    res.write(rest.subarray(0, 100_000));
    partIn(cache).then(() => res.destroy());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    fs.rmSync(cache, { recursive: true });
  });
  const source = {
    file: "editors.zip",
    url: `http://127.0.0.1:${server.address().port}/editors.zip`,
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  return { source, cache, bytes, asked };
}

test("a download that breaks off goes on where it was", async (t) => {
  const { source, cache, bytes, asked } = await archiveServer(t, { breaks: 1 });
  const target = await fetchArchive(source, cache);
  assert.ok(fs.readFileSync(target).equals(bytes));
  assert.equal(asked.length, 2);
  assert.match(asked[1], /^bytes=[1-9]\d*-$/);
  assert.deepEqual(fs.readdirSync(cache), ["editors.zip"]);
});

test("a download starts again where the server cannot go on in the middle", async (t) => {
  const { source, cache, bytes } = await archiveServer(t, {
    breaks: 1,
    knowsRanges: false,
  });
  const target = await fetchArchive(source, cache);
  assert.ok(fs.readFileSync(target).equals(bytes));
});

test("an archive that is not there, or not the right one, stops the build at once", async (t) => {
  const gone = await archiveServer(t, { status: 404 });
  await assert.rejects(fetchArchive(gone.source, gone.cache), /answered 404/);
  assert.equal(gone.asked.length, 1);
  const { source, cache, asked } = await archiveServer(t);
  const other = { ...source, sha256: "0".repeat(64) };
  await assert.rejects(fetchArchive(other, cache), /not the expected file/);
  const small = { ...source, size: 1_000 };
  await assert.rejects(fetchArchive(small, cache), /larger than expected/);
  assert.equal(asked.length, 2);
  assert.deepEqual(fs.readdirSync(cache), []);
});

test("a build removes what is old and leaves alone what another one is making", (t) => {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "office-cache-"));
  t.after(() => fs.rmSync(cache, { recursive: true }));
  // Higher than any process has.
  const stopped = "preparing-2147483646";
  const running = `preparing-${process.pid}`;
  for (const name of ["prepared-old", "prepared-new", stopped, running])
    fs.mkdirSync(path.join(cache, name));
  const loading = `editors.zip.${process.pid}.part`;
  for (const name of ["editors.zip", "editors.zip.2147483646.part", loading])
    fs.writeFileSync(path.join(cache, name), "");
  tidyUp(cache, path.join(cache, "prepared-new"));
  assert.deepEqual(fs.readdirSync(cache).sort(), [
    "editors.zip",
    loading,
    "prepared-new",
    running,
  ]);
});

test("the same files give the same version, in any order", (t) => {
  const version = (names) => {
    const folder = createFolder(scratch(t));
    for (const name of names) folder.put(name, Buffer.from(name));
    return folder.version();
  };
  assert.equal(version(["a", "b/c"]), version(["b/c", "a"]));
  assert.notEqual(version(["a", "b/c"]), version(["a", "b/d"]));
});

test("pasted pictures from the web go, and what the editors copied stays", () => {
  const { find, replace } = PATCHES.find(({ why }) => why.includes("pasted"));
  const code = `return ${replace}`;
  assert.ok(find.startsWith("_html_format.replace("));
  const paste = new Function("_html_format", code);
  const own =
    '<img class="pptData;123;AbC=" src="data:image/png;base64,AA=="/>';
  const drawn = '<img width="5" src="data:image/png;base64,AA=="/>';
  const web = '<img src="https://example.com/a.png" alt="data"/>';
  assert.equal(paste(`<p>${web}${own}${drawn}</p>`), `<p>${own}${drawn}</p>`);
});
