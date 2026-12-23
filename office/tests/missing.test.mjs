import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { convert } from "../src/converter/convert.js";
import { noticeMissing } from "../src/editor/missing.js";
import { makeBase } from "../src/files/reading.js";
import { pack, readZip, writeZip } from "../src/files/zip.js";

/* A part of the editors does not come. Nothing is wrong with the file then, and HQ has to
   hear that at once. */

const BLANK = new URL("../../server/files/blank/new.docx", import.meta.url);

/** Listens like a window, and hands over what happens. */
function target(more = {}) {
  const listeners = [];
  return {
    ...more,
    addEventListener: (name, listener) => listeners.push([name, listener]),
    happen(name, event) {
      for (const [one, listener] of listeners)
        if (one === name) listener(event);
    },
  };
}
const element = (localName, more = {}) => ({
  target: { localName, src: "", dataset: {}, ...more },
});

function editor(t, fetch = async () => ({ ok: true })) {
  t.mock.method(console, "error", () => {});
  const app = {};
  const document = target();
  const now = { missing: 0 };
  const onMissing = () => now.missing++;
  const parts = noticeMissing({ app, document, onMissing });
  const frame = target({ fetch });
  return { app, document, frame, parts, now };
}

test("a script that does not come is noticed, once", (t) => {
  const { app, frame, now } = editor(t);
  app.watchParts(frame);
  // A mistake in a script is something else, and so is a picture.
  frame.happen("error", { target: frame });
  frame.happen("error", element("img"));
  assert.equal(now.missing, 0);
  frame.happen("error", element("script"));
  frame.happen("error", element("script"));
  assert.equal(now.missing, 1);
});

test("a list that does not come is noticed, and the editor still hears of it", async (t) => {
  const lost = editor(t, async () => {
    throw new TypeError("Failed to fetch");
  });
  lost.app.watchParts(lost.frame);
  await assert.rejects(lost.frame.fetch("locale/en.json"), TypeError);
  assert.equal(lost.now.missing, 1);

  const gone = editor(t, async () => ({ ok: false, status: 404 }));
  gone.app.watchParts(gone.frame);
  assert.equal((await gone.frame.fetch("locale/en.json")).status, 404);
  assert.equal(gone.now.missing, 1);
});

test("the page of the editor itself does not come", (t) => {
  const { app, document, frame, now } = editor(t);
  document.happen("load", element("iframe"));
  assert.equal(now.missing, 1);

  const other = editor(t);
  other.app.watchParts(frame);
  other.document.happen("load", element("iframe"));
  assert.equal(other.now.missing, 0);
  assert.ok(app.watchParts);
});

test("once the file is on screen, only what the editor asks for once counts", async (t) => {
  const { app, frame, parts, now } = editor(t, async () => ({ ok: false }));
  app.watchParts(frame);
  parts.opened();
  await frame.fetch("lists.json");
  frame.happen("error", element("script"));
  assert.equal(now.missing, 0);
  const dataset = { requiremodule: "documenteditor/main/code" };
  frame.happen("error", element("script", { dataset }));
  assert.equal(now.missing, 1);
});

/** A worker that ends like this. */
function withWorker(t, end) {
  t.mock.method(console, "error", () => {});
  const now = { started: 0 };
  globalThis.Worker = class {
    constructor() {
      now.started++;
    }
    postMessage() {
      queueMicrotask(() => end(this));
    }
    terminate() {}
  };
  t.after(() => {
    delete globalThis.Worker;
  });
  return now;
}

test("a converter that does not come is not the fault of the file", async (t) => {
  withWorker(t, (worker) => worker.onerror({}));
  await assert.rejects(convert({}), { code: "unreached" });
  withWorker(t, (worker) => worker.onmessage({ data: { isMissing: true } }));
  await assert.rejects(convert({}), { code: "unreached" });
  withWorker(t, (worker) =>
    worker.onmessage({ data: { error: "It gave up with 88" } }),
  );
  await assert.rejects(convert({}), { message: "It gave up with 88" });
});

test("the first one to open a file does not take its drawings out because of that", async (t) => {
  const now = withWorker(t, (worker) => worker.onerror({}));
  const parts = readZip(fs.readFileSync(BLANK));
  const drawing = new TextEncoder().encode("a drawing");
  parts.set("word/media/image1.emf", await pack(drawing));
  const bytes = writeZip(parts);
  const file = { kind: "document", ext: "docx", bytes };
  await assert.rejects(makeBase(file), { code: "unreached" });
  assert.equal(now.started, 1);
});

/** Runs what host.html has inside its own tags. */
function firstPage() {
  const page = fs.readFileSync(
    new URL("../src/host.html", import.meta.url),
    "utf8",
  );
  const [, code] = /<script>([\s\S]*?)<\/script>/.exec(page);
  const window = target({ parent: {} });
  vm.runInNewContext(code, { window });
  /** HQ hands over its port. */
  const greet = () => {
    const said = [];
    const port = { postMessage: (what) => said.push(what) };
    let isStopped = false;
    window.happen("message", {
      source: window.parent,
      ports: [port],
      stopImmediatePropagation: () => {
        isStopped = true;
      },
    });
    port.onmessage?.({ data: { id: 1, say: "hello" } });
    return { said, isStopped };
  };
  return { window, greet };
}

test("the first page says itself when one of its scripts did not come", () => {
  const { window, greet } = firstPage();
  assert.deepEqual(greet(), { said: [], isStopped: false });
  window.happen("error", element("script"));
  const { said, isStopped } = greet();
  assert.equal(isStopped, true);
  assert.equal(said[0].id, 1);
  assert.equal(said[0].error.code, "unreached");
});
