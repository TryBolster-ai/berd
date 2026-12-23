import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createPlaying, partOf } from "../files/playing.mjs";
import { BlobStoreService } from "../services/blobStore.mjs";
import { startServer } from "./helpers.mjs";

let hq;
let id;
const film = Buffer.from(Array.from({ length: 1_000 }, (_, i) => i % 251));
before(async () => {
  hq = await startServer();
  const res = await fetch(
    `${hq.base}/files/upload?name=Site visit.mp4&access=private`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${hq.tokens.ben}` },
      body: film,
    },
  );
  id = (await res.json()).file.id;
});
after(() => hq.close());

const address = async (as = "ben") => {
  const { status, body } = await hq.call("POST", `/files/${id}/play`, {
    as,
    body: {},
  });
  return status === 200 ? new URL(body.path, hq.base).href : status;
};
/** As a player does, without anybody's sign-in. */
const get = async (url, range) => {
  const res = await fetch(url, { headers: range ? { Range: range } : {} });
  return {
    status: res.status,
    range: res.headers.get("content-range"),
    type: res.headers.get("content-type"),
    data: Buffer.from(await res.arrayBuffer()),
  };
};

test("a player gets the parts it asks for", async () => {
  const url = await address();
  const part = await get(url, "bytes=100-199");
  assert.equal(part.status, 206);
  assert.equal(part.range, "bytes 100-199/1000");
  assert.equal(part.type, "video/mp4");
  assert.deepEqual(part.data, film.subarray(100, 200));
  assert.deepEqual((await get(url, "bytes=990-")).data, film.subarray(990));
  assert.equal((await get(url, "bytes=1000-")).status, 416);
  // "Save video" in the player.
  const whole = await get(url);
  assert.equal(whole.status, 200);
  assert.deepEqual(whole.data, film);
});

test("an address works only as long as that person may open the file", async () => {
  await hq.call("POST", `/files/${id}/people`, {
    as: "ben",
    body: { people: { dev: "viewer" } },
  });
  await hq.db.upsertUser({ id: "dev", name: "Dev", handle: "@dev" });
  hq.tokens.dev = (await hq.db.createAuthSession("dev")).token;
  assert.equal(await address("dev"), 404);
  const share = (role) =>
    hq.call("POST", `/files/${id}/people`, {
      as: "ben",
      body: { people: { dev: role } },
    });
  await share("viewer");
  const url = await address("dev");
  assert.equal((await get(url, "bytes=0-9")).status, 206);
  await share(null);
  assert.equal((await get(url, "bytes=0-9")).status, 404);
  assert.equal((await get(`${url}x`, "bytes=0-9")).status, 404);
});

test("only video and sound are played, and nobody without a sign-in asks for it", async () => {
  const page = await hq.call("POST", "/files", {
    as: "ben",
    body: { kind: "page", title: "Plan" },
  });
  const asked = await hq.call("POST", `/files/${page.body.file.id}/play`, {
    as: "ben",
    body: {},
  });
  assert.equal(asked.status, 400);
  const nobody = await fetch(`${hq.base}/files/${id}/play`, { method: "POST" });
  assert.equal(nobody.status, 401);
});

test("an address ends after half a day", async () => {
  let time = 0;
  const { lookup, versions } = hq.server.files;
  const playing = createPlaying({
    lookup,
    versions,
    blobs: { sizeOf: async () => 10, getPart: async () => Buffer.alloc(10) },
    clock: () => time,
  });
  const ticket = await playing.ticket("ben", id);
  assert.equal((await playing.read(ticket, "bytes=0-")).status, 206);
  time = 13 * 60 * 60 * 1000;
  await assert.rejects(playing.read(ticket, "bytes=0-"), /has ended/);
});

test("what a player asks for is never more than the server wants to hold", () => {
  assert.deepEqual(partOf("bytes=0-", 100), { from: 0, to: 99 });
  assert.deepEqual(partOf("bytes=-10", 100), { from: 90, to: 99 });
  assert.deepEqual(partOf("bytes=-500", 100), { from: 0, to: 99 });
  assert.equal(partOf("bytes=100-", 100), null);
  assert.equal(partOf("bytes=5-2", 100), null);
  const large = partOf("bytes=10-", 1e9);
  assert.equal(large.to - large.from + 1, 4 * 1024 * 1024);
});

test("from S3, too, only the part that is asked for is fetched", async () => {
  const asked = [];
  const s3 = http.createServer((req, res) => {
    asked.push([req.method, req.headers.range]);
    const [from, to] = req.headers.range.match(/\d+/g).map(Number);
    res.writeHead(206);
    res.end(film.subarray(from, to + 1));
  });
  await new Promise((resolve) => s3.listen(0, "127.0.0.1", resolve));
  const store = new BlobStoreService(
    { queryOne: async () => ({ storage_backend: "s3", storage_key: "a/b" }) },
    null,
    fs.mkdtempSync(path.join(os.tmpdir(), "hq-s3-")),
  );
  store.getS3Config = async () => ({
    endpoint: `http://127.0.0.1:${s3.address().port}`,
    region: "us-east-1",
    bucket: "files",
    accessKeyId: "test",
    secretAccessKey: "test",
  });
  try {
    assert.deepEqual(await store.getPart("x", 5, 9), film.subarray(5, 10));
    assert.deepEqual(asked, [["GET", "bytes=5-9"]]);
  } finally {
    s3.close();
  }
});
