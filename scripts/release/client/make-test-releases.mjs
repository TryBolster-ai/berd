#!/usr/bin/env node
// Makes the small releases that the tests of src-tauri/src/services/hq_release.rs use, with
// the same scripts as a real one. So those tests also show that the app can read what a
// release writes. Run it again after changing how a release is described or signed:
//
//   node scripts/release/client/make-test-releases.mjs
//
// Each run makes new keys and throws the secret half away.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, RELEASE_FILES, SIGNATURE } from "./describe.mjs";
import { sign } from "./sign.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const OUT = path.join(ROOT, "src-tauri/src/services/hq_release_fixtures.json");
const work = mkdtempSync(path.join(tmpdir(), "hq-test-releases-"));

function makeKey(name) {
  const file = path.join(work, name);
  execFileSync(
    path.join(ROOT, "node_modules/.bin/tauri"),
    ["signer", "generate", "--ci", "-w", file],
    { stdio: "ignore" },
  );
  return {
    key: readFileSync(file, "utf8"),
    publicKey: readFileSync(`${file}.pub`, "utf8"),
  };
}

const page = (script, inline) =>
  `<!doctype html><html><head><script>${inline}</script></head>` +
  `<body><script type="module" src="/assets/${script}"></script></body></html>`;

async function make(name, keys, { committedAt, needs = ["command:a"], files }) {
  const dist = path.join(work, `dist-${name}`);
  mkdirSync(path.join(dist, "assets"), { recursive: true });
  for (const [file, text] of Object.entries(files))
    writeFileSync(path.join(dist, file), text);
  await describe(dist, { needs, committedAt });
  sign(dist, keys);
  const read = (file) => readFileSync(path.join(dist, file), "utf8");
  return {
    release: read(RELEASE_FILES),
    signature: read(SIGNATURE),
    files: Object.fromEntries(
      [
        "index.html",
        ...readdirSync(path.join(dist, "assets")).map((f) => `assets/${f}`),
      ].map((file) => [file, read(file)]),
    ),
  };
}

try {
  const ours = makeKey("ours");
  const theirs = makeKey("theirs");
  const same = { "assets/same.txt": "the same in every release" };
  const newer = {
    "index.html": page("new.js", "let n = 2;"),
    "assets/new.js": "new();",
    ...same,
  };
  const releases = {
    builtIn: await make("builtIn", ours, {
      committedAt: 1000,
      files: {
        "index.html": page("old.js", "let n = 1;"),
        "assets/old.js": "old();",
        ...same,
      },
    }),
    older: await make("older", ours, {
      committedAt: 500,
      files: {
        "index.html": page("older.js", ""),
        "assets/older.js": "older();",
      },
    }),
    newer: await make("newer", ours, { committedAt: 2000, files: newer }),
    newest: await make("newest", ours, {
      committedAt: 3000,
      files: {
        "index.html": page("newest.js", "let n = 3;"),
        "assets/newest.js": "newest();",
        ...same,
      },
    }),
    newest2: await make("newest2", ours, {
      committedAt: 3500,
      files: { "index.html": page("a.js", ""), "assets/a.js": "a();" },
    }),
    // The same screens, released once more.
    again: await make("again", ours, { committedAt: 2500, files: newer }),
    needsMore: await make("needsMore", ours, {
      committedAt: 4000,
      needs: ["command:a", "command:new"],
      files: newer,
    }),
    foreign: await make("foreign", theirs, { committedAt: 5000, files: newer }),
  };
  writeFileSync(
    OUT,
    `${JSON.stringify({ key: ours.publicKey.trim(), releases }, null, 2)}\n`,
  );
} finally {
  rmSync(work, { recursive: true });
}
