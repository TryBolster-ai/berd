import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS } from "../../server/files/agent/operations.mjs";
import * as document from "../src/commands/document.js";
import * as sheet from "../src/commands/sheet.js";
import * as slides from "../src/commands/slides.js";

/** The names in `({ sheet, range: cells, bold = true }) => …`. */
const fieldsOf = (run) =>
  /^\(\{([^}]*)\}\)/
    .exec(String(run))?.[1]
    .split(",")
    .map((name) => name.split(/[=:]/)[0].trim())
    .filter(Boolean)
    .sort() ?? [];

for (const [kind, { STEPS: carriedOut }] of Object.entries({
  document,
  sheet,
  slides,
}))
  test(`the agent is offered what the editor can do in a ${kind}, and nothing else`, () => {
    const offered = STEPS[kind];
    assert.deepEqual(
      Object.keys(offered).sort(),
      Object.keys(carriedOut).sort(),
    );
    for (const [name, { fields }] of Object.entries(offered))
      assert.deepEqual(
        fieldsOf(carriedOut[name].run),
        Object.keys(fields).sort(),
        name,
      );
  });

test("every step in a spreadsheet says which cells it writes to", () => {
  for (const [name, { cells }] of Object.entries(sheet.STEPS))
    assert.equal(typeof cells, "function", name);
});
