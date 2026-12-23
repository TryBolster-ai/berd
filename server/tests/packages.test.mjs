import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { serverPackages } from "../../scripts/server-packages.mjs";

const read = (name) =>
  JSON.parse(fs.readFileSync(new URL(`../${name}`, import.meta.url)));

test("the server's image gets the packages it imports, in the versions tested here", () => {
  const wanted = serverPackages();
  const fix = "run `node scripts/server-packages.mjs`";
  assert.deepEqual(read("package.json"), wanted, fix);
  const lock = read("package-lock.json").packages;
  for (const [name, version] of Object.entries(wanted.dependencies))
    assert.equal(lock[`node_modules/${name}`]?.version, version, fix);
});
