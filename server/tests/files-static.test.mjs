import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import zlib from "node:zlib";
import { startServer } from "./helpers.mjs";

const SCRIPT = `export const words = "${"the same words again ".repeat(500)}";`;
const INDEX = `<!doctype html><title>HQ</title>${"<p>words</p>".repeat(300)}`;

let hq;
let dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-static-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "index.html"), INDEX);
  fs.writeFileSync(path.join(dir, "assets/app-B1kZ9x_Q.js"), SCRIPT);
  fs.writeFileSync(
    path.join(dir, "assets/pdfium-Ck29dkQa.wasm"),
    Buffer.alloc(9_000),
  );
  fs.writeFileSync(path.join(dir, "logo.png"), Buffer.alloc(9_000));
  fs.writeFileSync(path.join(path.dirname(dir), "hq-outside.txt"), "secret");
  hq = await startServer({ staticDir: dir });
});
after(async () => {
  await hq.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(path.join(path.dirname(dir), "hq-outside.txt"));
});

/** Not `fetch`, which unpacks what it gets and tidies up the address. */
const get = (route, headers = {}, method = "GET") =>
  new Promise((resolve, reject) => {
    const { port } = hq.server.address();
    http
      .request({ port, path: route, headers, method }, (res) => {
        const parts = [];
        res.on("data", (d) => parts.push(d));
        res.on("end", () =>
          resolve({
            ...res,
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(parts),
          }),
        );
      })
      .on("error", reject)
      .end();
  });

const APP = "/assets/app-B1kZ9x_Q.js";

test("the app is sent packed, in the best way the browser can unpack", async () => {
  const br = await get(APP, { "accept-encoding": "gzip, deflate, br" });
  assert.equal(br.headers["content-encoding"], "br");
  assert.equal(zlib.brotliDecompressSync(br.body).toString(), SCRIPT);
  assert.ok(br.body.length < SCRIPT.length / 10);
  assert.equal(Number(br.headers["content-length"]), br.body.length);
  assert.match(br.headers.vary, /accept-encoding/i);

  const gzip = await get(APP, { "accept-encoding": "gzip, br;q=0" });
  assert.equal(gzip.headers["content-encoding"], "gzip");
  assert.equal(zlib.gunzipSync(gzip.body).toString(), SCRIPT);

  const plain = await get(APP);
  assert.equal(plain.headers["content-encoding"], undefined);
  assert.equal(plain.body.toString(), SCRIPT);
});

test("the PDF engine has the type that lets a browser start it while loading", async () => {
  const res = await get("/assets/pdfium-Ck29dkQa.wasm", {
    "accept-encoding": "br",
  });
  assert.equal(res.headers["content-type"], "application/wasm");
  assert.equal(res.headers["content-encoding"], "br");
});

test("pictures are packed already", async () => {
  const res = await get("/logo.png", { "accept-encoding": "br" });
  assert.equal(res.headers["content-encoding"], undefined);
});

test("a name with a hash is kept for good, and the page itself never", async () => {
  assert.match((await get(APP)).headers["cache-control"], /immutable/);
  assert.equal((await get("/")).headers["cache-control"], "no-cache");
  assert.doesNotMatch(
    (await get("/logo.png")).headers["cache-control"] ?? "",
    /immutable/,
  );
});

test("a browser that has it is told so without sending it again", async () => {
  const headers = { "accept-encoding": "br" };
  const first = await get("/", headers);
  const again = await get("/", {
    ...headers,
    "if-none-match": first.headers.etag,
  });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
});

test("a newer build is seen at once", async () => {
  await get("/", { "accept-encoding": "br" });
  const file = path.join(dir, "index.html");
  fs.writeFileSync(file, INDEX.replace("HQ", "HQ, newer"));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5_000));
  const { body } = await get("/", { "accept-encoding": "br" });
  assert.match(zlib.brotliDecompressSync(body).toString(), /HQ, newer/);
});

test("HEAD answers without the content", async () => {
  const res = await get(APP, {}, "HEAD");
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 0);
});

test("nothing outside the folder is sent", async () => {
  for (const route of [
    "/../hq-outside.txt",
    "/%2e%2e/hq-outside.txt",
    "/assets/..%2f..%2fhq-outside.txt",
  ]) {
    const { body } = await get(route);
    assert.doesNotMatch(body.toString(), /secret/, route);
  }
});

test("live updates and downloads are sent as they are", async () => {
  const headers = {
    "accept-encoding": "br, gzip",
    authorization: `Bearer ${hq.tokens.ana}`,
  };
  const abort = new AbortController();
  const events = await fetch(`${hq.base}/events?token=${hq.tokens.ana}`, {
    headers,
    signal: abort.signal,
  });
  assert.equal(events.headers.get("content-encoding"), null);
  // The first words arrive although the answer never ends.
  const { value } = await events.body.getReader().read();
  assert.ok(value.length > 0);
  abort.abort();

  const words = "the same words again ".repeat(500);
  const { body } = await hq.call("POST", "/files/upload?name=a.txt", {
    as: "ana",
    raw: words,
  });
  const file = await get(`/api/v1/files/${body.file.id}/content`, headers);
  assert.equal(file.headers["content-encoding"], undefined);
  assert.equal(file.body.toString(), words);
});

test("a long list of files is sent packed too, and a short answer as it is", async () => {
  const title = (i) => `A page about the roof of house number ${i}`;
  for (let i = 0; i < 40; i += 1)
    await hq.call("POST", "/files", {
      as: "ana",
      body: { kind: "page", title: title(i) },
    });
  const list = (headers) =>
    get("/api/v1/files", {
      authorization: `Bearer ${hq.tokens.ana}`,
      ...headers,
    });
  const plain = await list();
  assert.equal(plain.headers["content-encoding"], undefined);
  const packed = await list({ "accept-encoding": "gzip, br" });
  assert.equal(packed.headers["content-encoding"], "gzip");
  assert.ok(packed.body.length < plain.body.length / 5);
  assert.deepEqual(
    JSON.parse(zlib.gunzipSync(packed.body)).files.map((f) => f.title),
    JSON.parse(plain.body).files.map((f) => f.title),
  );
  const short = await get("/api/v1/files/none", {
    authorization: `Bearer ${hq.tokens.ana}`,
    "accept-encoding": "gzip",
  });
  assert.equal(short.headers["content-encoding"], undefined);
  assert.equal(short.status, 404);
});
