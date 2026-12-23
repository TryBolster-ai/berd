import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { largeFiles } from "../src/warm.js";

const DIST = path.join(import.meta.dirname, "../dist");
const isBuilt = fs.existsSync(path.join(DIST, "host.html"));

test("everything that is fetched early is a file that is there", {
  skip: !isBuilt && "the editors are not built",
}, () => {
  const [version] = /\w+(?=\/hq\/main\.js)/.exec(
    fs.readFileSync(path.join(DIST, "host.html"), "utf8"),
  );
  const names = largeFiles(["document", "sheet", "slides"]);
  assert.equal(new Set(names).size, names.length);
  for (const name of names)
    assert.ok(
      fs.existsSync(path.join(DIST, version, name.replace("?", ""))),
      name,
    );
});
