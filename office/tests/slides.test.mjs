import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as slides from "../src/commands/slides.js";
import { partsOf as colorParts } from "../src/commands/slides/look.js";
import { placeTypeOf } from "../src/commands/slides/names.js";
import { kindOf } from "../src/commands/slides/read.js";
import { fitInto, largestGap } from "../src/commands/slides/room.js";
import { linesIn } from "../src/commands/slides/texts.js";
import { lossesIn } from "../src/files/losses.js";
import { partsOf } from "./parts.mjs";

const FOLDER = new URL("../src/commands/slides/", import.meta.url);

// Only the text of these gets into the editor. Something else beside them in a file works
// in a test and is missing there.
test("everything the steps for slides need goes into the editor with them", () => {
  const given = new Set(slides.HELPERS.map((helper) => helper.name));
  for (const name of fs.readdirSync(FOLDER)) {
    const text = fs.readFileSync(new URL(name, FOLDER), "utf8");
    for (const line of text.match(/^(export )?(const|let|class)\b.*$/gm) ?? [])
      assert.match(line, /^export const [A-Z]+ = \{$/, `${name}: ${line}`);
    for (const [, helper] of text.matchAll(/^(?:export )?function (\w+)/gm))
      assert.ok(given.has(helper), `${helper} in ${name} is not exported`);
  }
  assert.equal(given.size, slides.HELPERS.length, "two have the same name");
});

test("a script with all steps for slides can be read by the editor", () => {
  const steps = Object.entries(slides.STEPS).map(
    ([name, { run }]) => `${name}: ${run}`,
  );
  const script = `${slides.HELPERS.join("\n")}
    ({${steps.join(",")}}); (${slides.begin}); (${slides.finish}); (${slides.read})`;
  assert.doesNotThrow(() => new Function(script));
});

test("text for a slide is read line by line", () => {
  assert.deepEqual(
    linesIn("Plan\n- One\n  - Two **now**\n\n3. Three\n4. Four"),
    [
      { level: 0, marker: "", start: undefined, words: "Plan" },
      { level: 0, marker: "- ", start: undefined, words: "One" },
      { level: 1, marker: "- ", start: undefined, words: "Two **now**" },
      { level: 0, marker: "1. ", start: 3, words: "Three" },
      { level: 0, marker: "1. ", start: 3, words: "Four" },
    ],
  );
  assert.equal(linesIn(["2026 was good", "-5 degrees"])[0].marker, "");
  assert.equal(linesIn("-5 degrees")[0].words, "-5 degrees");
  assert.equal(linesIn("").length, 1);
});

test("a new thing goes where there is room, and keeps its shape", () => {
  const show = { GetWidth: () => 3200, GetHeight: () => 1800 };
  const title = { x: 200, y: 100, width: 2800, height: 200 };
  const left = { x: 200, y: 400, width: 1300, height: 1200 };
  const gap = largestGap([title, left], show, 200);
  assert.ok(gap.x > left.x + left.width, "beside the text");
  assert.ok(gap.y > title.y + title.height, "under the title");
  assert.ok(gap.x + gap.width <= 3000 && gap.y + gap.height <= 1600);
  const picture = fitInto(gap, { width: 400, height: 100 });
  assert.equal(Math.round(picture.width / picture.height), 4);
  assert.ok(picture.width <= gap.width && picture.height <= gap.height);
});

test("colours are read as people write them", () => {
  assert.deepEqual(colorParts("#1f6feb"), [31, 111, 235]);
  assert.deepEqual(colorParts("#0af"), [0, 170, 255]);
  assert.throws(() => colorParts("blueish"), /no colour/);
});

test("a deck says what it loses when it is saved here", async () => {
  const deck = (more, parts = {}) =>
    partsOf({
      "ppt/presentation.xml": `<p:presentation>${more}</p:presentation>`,
      ...parts,
    });
  assert.deepEqual(await lossesIn("slides", await deck("")), []);
  assert.deepEqual(
    await lossesIn(
      "slides",
      await deck(
        '<p:embeddedFontLst><p:embeddedFont/></p:embeddedFontLst><p14:sectionLst><p14:section name="A"/></p14:sectionLst>',
      ),
    ),
    ["sections", "built-in fonts"],
  );
  const diagram = (id) => ({
    "ppt/diagrams/drawing1.xml": '<dsp:sp modelId="{A}"/>',
    "ppt/diagrams/data1.xml": `<dgm:pt modelId="${id}" type="pres"/>`,
  });
  assert.deepEqual(
    await lossesIn("slides", await deck("", diagram("{A}"))),
    [],
  );
  assert.deepEqual(await lossesIn("slides", await deck("", diagram("{B}"))), [
    "diagrams",
  ]);
  assert.deepEqual(await lossesIn("sheet", await deck("")), []);
});

test("a shape whose creation was half undone can still be read", () => {
  // What the editor does with one.
  const half = {
    GetPlaceholder() {
      throw new TypeError("Cannot read properties of null (reading 'ph')");
    },
  };
  assert.equal(placeTypeOf(half), "");
  assert.equal(kindOf("shape", half), "shape");
  const title = { GetPlaceholder: () => ({ GetType: () => "title" }) };
  assert.equal(placeTypeOf(title), "title");
  assert.equal(kindOf("shape", title), "place");
});
