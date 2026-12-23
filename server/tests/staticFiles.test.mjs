import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { startServer } from "./helpers.mjs";

const page = "<!doctype html><title>Bolster HQ</title>";
const code = `export const hq = "${"bolster ".repeat(2000)}";`;
const script = fileURLToPath(
  new URL("../../scripts/compress-dist.mjs", import.meta.url),
);

let dist;
let hq;
let origin;

before(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), "hq-dist-"));
  fs.mkdirSync(path.join(dist, "assets"));
  fs.writeFileSync(path.join(dist, "index.html"), page);
  fs.writeFileSync(path.join(dist, "assets/app-1.js"), code);
  execFileSync(process.execPath, [script, dist]);
  fs.writeFileSync(path.join(dist, "assets/plain-1.js"), code);
  hq = await startServer({ staticDir: dist });
  origin = new URL(hq.base).origin;
});

after(async () => {
  await hq.close();
  fs.rmSync(dist, { recursive: true, force: true });
});

// Not fetch, which undoes the compression by itself.
const get = (address, accept, method = "GET") =>
  new Promise((resolve, reject) => {
    http
      .request(
        `${origin}${address}`,
        { method, headers: accept ? { "accept-encoding": accept } : {} },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      )
      .on("error", reject)
      .end();
  });

test("a browser gets the smallest copy it can read", async () => {
  const br = await get("/assets/app-1.js", "gzip, deflate, br, zstd");
  assert.equal(br.headers["content-encoding"], "br");
  assert.equal(brotliDecompressSync(br.body).toString(), code);
  assert.ok(br.body.length < code.length / 10);

  const gz = await get("/assets/app-1.js", "gzip");
  assert.equal(gz.headers["content-encoding"], "gzip");
  assert.equal(gunzipSync(gz.body).toString(), code);

  for (const res of [br, gz]) {
    assert.match(res.headers["content-type"], /^application\/javascript/);
    assert.equal(Number(res.headers["content-length"]), res.body.length);
    assert.equal(res.headers.vary, "Accept-Encoding");
    assert.match(res.headers["cache-control"], /immutable/);
  }
});

test("whoever cannot read a compressed file gets it as it is", async () => {
  for (const accept of [undefined, "identity", "br;q=0, gzip;q=0.0"]) {
    const res = await get("/assets/app-1.js", accept);
    assert.equal(res.headers["content-encoding"], undefined);
    assert.equal(res.body.toString(), code);
  }
  const uncompressed = await get("/assets/plain-1.js", "br");
  assert.equal(uncompressed.headers["content-encoding"], undefined);
  assert.equal(uncompressed.body.toString(), code);
});

test("asking about a file gives the same answer without the file", async () => {
  const res = await get("/assets/app-1.js", "br", "HEAD");
  assert.equal(res.headers["content-encoding"], "br");
  assert.ok(Number(res.headers["content-length"]) > 0);
  assert.equal(res.body.length, 0);
});

test("any page is HQ, but a file that is gone is not", async () => {
  for (const address of ["/", "/channels/bugs", "/../../etc/passwd"]) {
    const res = await get(address);
    assert.equal(res.status, 200);
    assert.equal(res.headers["cache-control"], "no-cache");
    assert.equal(res.body.toString(), page);
  }
  for (const address of ["/assets/app-0.js", "/assets/", "/%zz"]) {
    const res = await get(address);
    assert.equal(res.status, 404, address);
    assert.equal(res.headers["cache-control"], "no-store");
  }
  assert.equal((await get("/%00")).body.toString(), page);
});
