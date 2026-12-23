import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createReceiving } from "../receiving.mjs";
import { BlobStoreService } from "../services/blobStore.mjs";
import { startServer } from "./helpers.mjs";

/* HQ has 2 GB of memory for everyone, and one file can have 200 MB. */

const MB = 1024 * 1024;
const film = crypto.randomBytes(9 * MB + 7);
let dir;
let hq;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-large-"));
  hq = await startServer();
});
after(async () => {
  await hq.close();
  fs.rmSync(dir, { recursive: true });
});

/** A server that takes in what it is sent, and holds it until it is told to let go. */
async function taking(t, options) {
  const receiving = createReceiving({ dir, ...options });
  const held = [];
  const server = http.createServer(async (req, res) => {
    const sent = receiving.from(req);
    try {
      const data = await sent.bytes(20 * MB);
      await new Promise((letGo) => held.push({ data, letGo }));
      res.end("saved");
    } catch (err) {
      res.writeHead(err.statusCode ?? 500).end(err.message);
    } finally {
      sent.done();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const send = async (body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}`, {
      method: "POST",
      body,
    });
    return { status: res.status, text: await res.text() };
  };
  return { send, held };
}
const until = async (look) => {
  while (!look()) await new Promise((r) => setTimeout(r, 5));
};

test("only as many large uploads are in memory as there is room for", async (t) => {
  const { send, held } = await taking(t, { most: 20 * MB });
  const sending = [send(film), send(film), send(film)];
  await until(() => held.length === 2);
  // The third is there, on the disk, and waits.
  await until(() => fs.readdirSync(dir).length === 1);
  // A small one does not wait for it.
  const small = send("hello");
  await until(() => held.length === 3);
  assert.equal(String(held[2].data), "hello");
  held[2].letGo();
  assert.equal((await small).text, "saved");

  held[0].letGo();
  await until(() => held.length === 4);
  for (const { data, letGo } of held) {
    if (data.length > MB) assert.ok(data.equals(film));
    letGo();
  }
  for (const { text } of await Promise.all(sending))
    assert.equal(text, "saved");
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("one that is larger than the room there is goes alone, and one too large not at all", async (t) => {
  const { send, held } = await taking(t, { most: MB });
  const alone = send(film);
  await until(() => held.length === 1);
  held[0].letGo();
  assert.equal((await alone).status, 200);
  const { status, text } = await send(Buffer.alloc(21 * MB));
  assert.equal(status, 413);
  assert.match(text, /at most 20 MB/);
  await until(() => fs.readdirSync(dir).length === 0);
});

test("a file of several pieces comes back as it was sent", async () => {
  const headers = { Authorization: `Bearer ${hq.tokens.ben}` };
  const at = `${hq.base}/files`;
  const sent = await fetch(`${at}/upload?name=Site.mp4`, {
    method: "POST",
    headers,
    body: film,
  });
  const { id } = (await sent.json()).file;
  const res = await fetch(`${at}/${id}/content`, { headers });
  assert.equal(res.headers.get("content-length"), String(film.length));
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(film));
});

test("S3 gets the length with it, and all of the bytes", async () => {
  const kept = new Map();
  const s3 = http.createServer(async (req, res) => {
    if (req.method === "GET") return res.end(kept.get(req.url).data);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = Buffer.concat(chunks);
    kept.set(req.url, { data, headers: req.headers });
    res.end();
  });
  await new Promise((r) => s3.listen(0, "127.0.0.1", r));
  const store = new BlobStoreService(hq.db, null, dir);
  store.getS3Config = async () => ({
    s3Configured: true,
    endpoint: `http://127.0.0.1:${s3.address().port}`,
    region: "us-east-1",
    bucket: "files",
    prefix: "hq",
    accessKeyId: "test",
    secretAccessKey: "test",
  });
  try {
    for (const contentBuffer of [film, Buffer.alloc(0)]) {
      const { id } = await store.putBlob({ filename: "a.mp4", contentBuffer });
      const { headers } = [...kept.values()].at(-1);
      // S3 refuses anything that comes without it.
      assert.equal(headers["content-length"], String(contentBuffer.length));
      assert.equal(headers["transfer-encoding"], undefined);
      assert.ok((await store.getBlob(id)).data.equals(contentBuffer));
    }
  } finally {
    s3.closeAllConnections();
    s3.close();
  }
});
