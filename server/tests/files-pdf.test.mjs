import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { extractText } from "../files/extract.mjs";
import { createReader } from "../files/reading/thread.mjs";
import { startServer } from "./helpers.mjs";
import { makePdf } from "./makePdf.mjs";

const textIn = (bytes) => extractText({ kind: "pdf", ext: "pdf" }, bytes);

test("the words of each page are found under its number", async () => {
  const text = await textIn(
    makePdf({ pages: ["Rent is due on Monday", "Signed by both"] }),
  );
  assert.match(text, /# Page 1\s+Rent is due on Monday/);
  assert.match(text, /# Page 2\s+Signed by both/);
});

test("a form gives the name of every field, also of an empty one", async () => {
  const text = await textIn(
    makePdf({ fields: { "tenant.name": "Ada Byron", "tenant.phone": "" } }),
  );
  assert.match(text, /# Form\ntenant\.name: Ada Byron\ntenant\.phone:/);
});

test("a locked or scanned PDF gives nothing, and no error", async () => {
  assert.equal(await textIn(makePdf({ lockedWith: "a password" })), "");
  assert.equal(await textIn(makePdf({ pages: [null, null] })), "");
});

test("one that takes too much memory fails, and the server goes on", async () => {
  const reader = createReader({
    longestMs: 30_000,
    maxBytes: 48 * 1024 * 1024,
  });
  // 100 KB that unpack to 100 MB.
  const bytes = makePdf({ pages: [" ".repeat(100_000_000)], isPacked: true });
  assert.ok(bytes.length < 200_000);
  await assert.rejects(reader.read({ ext: "pdf", bytes }));
  const next = await reader.read({ ext: "pdf", bytes: makePdf({}) });
  assert.match(next, /Hello/);
  await reader.end();
});

test("the caller keeps its bytes", async () => {
  const bytes = makePdf({ pages: ["Mine"] });
  const before = Buffer.from(bytes);
  await textIn(bytes);
  assert.deepEqual(bytes, before);
});

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());

test("search finds what an uploaded PDF says", async () => {
  const res = await hq.call("POST", "/files/upload?name=Lease.pdf", {
    as: "ana",
    raw: makePdf({ pages: ["The greenhouse stays with the tenant"] }),
  });
  assert.equal(res.status, 200, res.body?.error);
  // It is read after the upload was answered.
  for (let i = 0; i < 100; i++) {
    const { body } = await hq.call("GET", "/files/search?q=greenhouse", {
      as: "ana",
    });
    if (body.hits.length) return assert.equal(body.hits[0].title, "Lease");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail("the words were not found");
});
