import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fetchArchive } from "../build/archive.mjs";

/* The programs come from a server of others while a release waits for them. */

const program = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 253));

/** A server that answers each request with the next of these, the last one for good. */
async function serverWith(t, ...answers) {
  const asked = [];
  const server = http.createServer((req, res) => {
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range)?.[1] ?? 0);
    asked.push(from);
    (answers.length > 1 ? answers.shift() : answers[0])(res, from);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-archive-"));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true });
  });
  t.mock.method(console, "log", () => {});
  const get = () =>
    fetchArchive(
      {
        file: "editors.zip",
        url: `http://127.0.0.1:${server.address().port}/editors.zip`,
        size: program.length,
        sha256: createHash("sha256").update(program).digest("hex"),
      },
      dir,
      { pauseMs: 1 },
    );
  return { get, asked, dir };
}
const all = (res, from) => {
  res.writeHead(from ? 206 : 200).end(program.subarray(from));
};
const breaksOff = (res, from) => {
  res.writeHead(from ? 206 : 200, {
    "Content-Length": program.length - from,
  });
  res.write(program.subarray(from, from + 100_000), () =>
    setTimeout(() => res.destroy(), 20),
  );
};
const busy = (res) => res.writeHead(503).end();

test("a connection that breaks off goes on from where it was", async (t) => {
  const { get, asked } = await serverWith(t, busy, breaksOff, breaksOff, all);
  const file = await get();
  assert.ok(fs.readFileSync(file).equals(program));
  assert.deepEqual(asked, [0, 0, 100_000, 200_000]);
  // The next build has it.
  await get();
  assert.equal(asked.length, 4);
});

test("a server that always sends all of it is fine as well", async (t) => {
  const { get } = await serverWith(t, breaksOff, (res) => all(res, 0));
  assert.ok(fs.readFileSync(await get()).equals(program));
});

test("another file than the one that was checked is never used", async (t) => {
  const other = Buffer.from(program);
  other[5] ^= 1;
  for (const [sent, says] of [
    [other, /sha256/],
    [Buffer.concat([program, program]), /too large/],
  ]) {
    const { get, asked, dir } = await serverWith(t, (res) => res.end(sent));
    await assert.rejects(get(), says);
    assert.equal(asked.length, 1);
    assert.ok(!fs.existsSync(path.join(dir, "editors.zip")));
  }
});

test("it gives up when the file is gone, or never comes", async (t) => {
  const gone = await serverWith(t, (res) => res.writeHead(404).end());
  await assert.rejects(gone.get(), /answered 404/);
  assert.equal(gone.asked.length, 1);
  const down = await serverWith(t, busy);
  await assert.rejects(down.get(), /answered 503/);
  assert.ok(down.asked.length > 1);
});
