import assert from "node:assert/strict";
import test from "node:test";
import { fillChart } from "../../office/src/commands/slides/numbers.js";
import { THINGS } from "../../office/src/commands/slides/things.js";
import { checkOperations, guideFor } from "../files/agent/operations.mjs";
import { CHARTS, SHAPES } from "../files/agent/steps/slidesChecks.mjs";

const check = (...steps) => checkOperations("slides", steps);

test("steps for slides take a number or a name for a slide, and a place in two forms", () => {
  const steps = [
    {
      do: "addSlide",
      layout: "Title and text",
      name: "plan",
      texts: { Title: "Plan", Text: ["- One", "- Two"] },
      after: 0,
    },
    { do: "setText", slide: "plan", shape: "Title", text: "The plan" },
    { do: "addPicture", slide: 2, picture: "file-1", at: "Picture" },
    {
      do: "addPicture",
      slide: 2,
      picture: "file-1",
      at: { x: 5, y: 20, w: 40, h: 60 },
    },
  ];
  assert.deepEqual(check(...steps), steps);
});

test("what is not in the list does not reach the editor", () => {
  assert.deepEqual(
    check({ do: "setNotes", slide: 1, text: "Hi", script: "alert(1)" }),
    [{ do: "setNotes", slide: 1, text: "Hi" }],
  );
  assert.throws(() => check({ do: "runMacro", text: "x" }), /no step/);
  assert.throws(() => check({ do: "setNotes", slide: 1 }), /needs "text"/);
});

test("a table or a chart that would come out wrong goes back to the model", () => {
  const table = (rows) => check({ do: "addTable", slide: 1, rows });
  assert.doesNotThrow(() =>
    table([
      ["A", "B"],
      ["1", 2],
    ]),
  );
  for (const rows of [[], [[]], ["A,B"], [[["A"]]]])
    assert.throws(() => table(rows), /list of rows/);
  const chart = (series, categories = ["Q1", "Q2"]) =>
    check({ do: "addChart", slide: 1, kind: "bar", categories, series });
  assert.doesNotThrow(() => chart([{ name: "A", values: [1, 2] }]));
  assert.throws(() => chart([]), /at least one series/);
  assert.throws(() => chart([{ name: "A", values: [1] }]), /every category/);
  assert.throws(() => chart([{ name: "A", values: ["1", "2"] }]), /one number/);
});

test("what the server can tell is wrong goes back to the model", () => {
  const wrong = (step, says) => assert.throws(() => check(step), says);
  const at = { x: 5, y: 20, w: 40, h: 60 };
  const shape = { do: "addShape", slide: 1, kind: "star", at };
  assert.doesNotThrow(() => check({ ...shape, fill: "none", color: "#fff" }));
  wrong({ ...shape, kind: "banana" }, /"kind" should be text, rectangle/);
  wrong({ ...shape, at: { ...at, x: 640 } }, /percent/);
  wrong({ ...shape, at: { x: 5, y: 20 } }, /needs numbers/);
  wrong({ ...shape, fill: "blue" }, /"fill" should be accent1/);
  wrong({ ...shape, color: "none" }, /"color" should be accent1/);
  wrong({ ...shape, size: 5000 }, /from 6 to 400/);
  wrong({ ...shape, text: [{ words: "a" }] }, /list of lines/);
  const change = { do: "changeShape", slide: 1, shape: "Title" };
  assert.doesNotThrow(() => check({ ...change, at: { y: 80 } }));
  wrong({ ...change, at: { y: "80" } }, /needs numbers/);
  const texts = { Title: "A", Text: null };
  wrong({ do: "addSlide", layout: "Quote", texts }, /"Text" should be text/);
  wrong({ do: "setTheme" }, /which colours/);
  wrong({ do: "setTheme", colors: { accent9: "#fff" } }, /"accent9"/);
  wrong({ do: "deleteSlides", slides: [] }, /"slides" is empty/);
  wrong({ do: "replaceText", find: "", replace: "x" }, /"find" is empty/);
  wrong({ do: "alignShapes", slide: 1, shapes: ["A"], to: "up" }, /"to"/);
  wrong({ do: "setBackground", color: "none" }, /"color"/);
  assert.doesNotThrow(() => check({ do: "setBackground", color: "layout" }));
});

test("the editor knows every shape and chart that the model may name", () => {
  const added = String(THINGS.addShape.run);
  for (const kind of SHAPES) assert.ok(added.includes(kind), kind);
  for (const kind of CHARTS) assert.ok(String(fillChart).includes(kind), kind);
});

test("the model reads about every step", () => {
  const guide = guideFor("slides");
  for (const step of ["addSlide", "setTheme", "addChart", "alignShapes"])
    assert.match(guide, new RegExp(`"do": "${step}"`));
});
