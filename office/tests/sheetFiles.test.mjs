import assert from "node:assert/strict";
import { test } from "node:test";
import { rightAxes } from "../src/files/axes.js";
import { rewriteCells } from "../src/files/cells.js";
import { lossesIn } from "../src/files/losses.js";
import { rightNames } from "../src/files/names.js";
import { pack, unpack } from "../src/files/zip.js";

/* What happens to a spreadsheet on its way into the editor and out of it. */

async function partsOf(texts) {
  const parts = new Map();
  for (const [name, text] of Object.entries(texts))
    parts.set(name, await pack(new TextEncoder().encode(text)));
  return parts;
}
const textOf = async (parts, name) =>
  new TextDecoder().decode(await unpack(parts.get(name)));

test("rows on top of every printed page keep the name that Excel knows", () => {
  const name = (about, range) => `<definedName ${about}>${range}</definedName>`;
  const filter = name(
    'name="_xlnm._FilterDatabase" localSheetId="0"',
    "A!$A$1",
  );
  const text = [
    filter,
    name('name="Print_Titles" localSheetId="0"', "A!$1:$1"),
    name('name="Print_Titles" localSheetId="1"', "B!$1:$1"),
    name('name="Print_Titles"', "A!$C$1"),
    filter,
  ].join("");
  assert.equal(
    rightNames(text),
    [
      filter,
      name('name="_xlnm.Print_Titles" localSheetId="0"', "A!$1:$1"),
      name('name="_xlnm.Print_Titles" localSheetId="1"', "B!$1:$1"),
      name('name="Print_Titles"', "A!$C$1"),
    ].join(""),
  );
});

test("a 0 that stands for a formula nobody has worked out is taken away", async () => {
  const cells =
    '<c r="A1"><f>1+1</f><v>0</v></c><c r="A2"><f t="shared" si="0"/><v>0</v></c><c r="A3"><v>0</v></c><c r="A4"><f>B1</f><v>7</v></c>';
  const file = (about) =>
    partsOf({
      "xl/workbook.xml": `<workbook><calcPr calcId="1"${about}/></workbook>`,
      "xl/worksheets/sheet1.xml": cells,
    });
  const parts = await file(' fullCalcOnLoad="1"');
  assert.equal(await rewriteCells(parts), true);
  assert.equal(
    await textOf(parts, "xl/worksheets/sheet1.xml"),
    '<c r="A1"><f>1+1</f></c><c r="A2"><f t="shared" si="0"/></c><c r="A3"><v>0</v></c><c r="A4"><f>B1</f><v>7</v></c>',
  );
  assert.equal(await rewriteCells(await file("")), false);
});

test("what a spreadsheet will lose is found, each thing once", async () => {
  const sheet =
    '<worksheet><scenarios><scenario name="a"/></scenarios></worksheet>';
  const parts = await partsOf({
    "xl/workbook.xml": "<workbook/>",
    "xl/vbaProject.bin": "x",
    "xl/vbaProjectSignature.bin": "x",
    "xl/worksheets/sheet1.xml": sheet,
    "xl/worksheets/sheet2.xml": sheet,
    "xl/pivotTables/pivotTable1.xml": "<x/>",
  });
  assert.deepEqual(await lossesIn("sheet", parts), ["macros", "scenarios"]);
  parts.delete("xl/vbaProject.bin");
  parts.delete("xl/vbaProjectSignature.bin");
  assert.deepEqual(await lossesIn("document", parts), []);
});

test("two axes that cross do not both stand on the left", () => {
  const axis = (kind, id, crosses, place) =>
    `<c:${kind}><c:axId val="${id}"/><c:axPos val="${place}"/><c:crossAx val="${crosses}"/></c:${kind}>`;
  const places = (text) =>
    [...rightAxes(text).matchAll(/axPos val="(.)"/g)]
      .map(([, p]) => p)
      .join("");
  const both = axis("catAx", 10, 100, "l") + axis("valAx", 100, 10, "l");
  assert.equal(places(both), "bl");
  assert.equal(places(`<c:barDir val="bar"/>${both}`), "lb");
  const points = axis("valAx", 10, 100, "l") + axis("valAx", 100, 10, "l");
  assert.equal(places(points), "bl");
  // What Excel writes stays, also with a second axis on the right.
  const fine =
    axis("catAx", 1, 2, "b") +
    axis("valAx", 2, 1, "l") +
    axis("valAx", 3, 4, "r") +
    axis("catAx", 4, 3, "t");
  assert.equal(rightAxes(fine), fine);
});
