import assert from "node:assert/strict";
import { test } from "node:test";
import { rewriteCells } from "../src/files/cells.js";
import {
  checkWritten,
  formatOf,
  isLocked,
  needsPassword,
} from "../src/files/formats.js";
import { rewriteRtf, writeSymbolsOut } from "../src/files/letters.js";
import { takeOutMacros } from "../src/files/macros.js";
import { isWhole } from "../src/files/whole.js";
import { signOf } from "../src/files/wingdings.js";
import { readZip, unpack, writeZip } from "../src/files/zip.js";
import { partsOf, textIn } from "./parts.mjs";

const bytesOf = (text) => new TextEncoder().encode(text);

test("a zip comes back as it was", async () => {
  const parts = await partsOf({
    "a.txt": "words ".repeat(500),
    "ü/b.xml": "<b/>",
  });
  const again = readZip(writeZip(parts));
  assert.deepEqual([...again.keys()], ["a.txt", "ü/b.xml"]);
  assert.equal(await textIn(again, "a.txt"), "words ".repeat(500));
  assert.throws(() => readZip(bytesOf("no zip at all, only some words")));
});

test("a part with other bytes than were put in is an error", async () => {
  const zip = writeZip(
    new Map([["a", { ...(await partsOf({ a: "one" })).get("a"), crc: 1 }]]),
  );
  await assert.rejects(unpack(readZip(zip).get("a")), /damaged/);
});

test("a file that unpacks to more than it says, or than there is room for, is refused", async () => {
  const part = (await partsOf({ a: "0".repeat(1_000_000) })).get("a");
  const lying = writeZip(new Map([["a", { ...part, size: 10 }]]));
  await assert.rejects(unpack(readZip(lying).get("a")), /damaged/);
  const huge = { ...part, size: 0x30000000 };
  const bomb = writeZip(
    new Map([
      ["a", huge],
      ["b", huge],
    ]),
  );
  assert.throws(() => readZip(bomb), /too large/);
});

test("what a file is, is found in it and not in its name", async () => {
  const word = writeZip(await partsOf({ "word/document.xml": "<a/>" }));
  assert.equal(formatOf("document", "docm", word), "docx");
  // Word on the web.
  const web = writeZip(await partsOf({ "word/document2.xml": "<a/>" }));
  assert.equal(formatOf("document", "docx", web), "docx");
  const odt = writeZip(await partsOf({ "content.xml": "<a/>" }));
  assert.equal(formatOf("document", "docx", odt), "odt");
  assert.equal(formatOf("document", "doc", bytesOf("{\\rtf1 hello}")), "rtf");
  assert.throws(() => formatOf("sheet", "xlsx", word), /not an office file/);
  assert.throws(
    () => formatOf("document", "doc", bytesOf("<html>a page</html>")),
    /not an office file/,
  );
  assert.throws(
    () => formatOf("document", "docx", new Uint8Array()),
    /nothing/,
  );
  const locked = new Uint8Array(600);
  locked.set([0xd0, 0xcf, 0x11, 0xe0]);
  assert.equal(formatOf("sheet", "xls", locked), "xls");
  assert.equal(isLocked(locked), false);
  locked.set(
    [..."EncryptedPackage"].flatMap((c) => [c.charCodeAt(0), 0]),
    100,
  );
  assert.equal(isLocked(locked), true);
});

test("a password is asked for, and a wrong one is said to be wrong", async () => {
  // HQ shows its form for this code.
  assert.equal(needsPassword(false).code, "protected");
  assert.equal(needsPassword(true).code, "protected");
  assert.match(needsPassword(true).message, /not the password/);
  // Another way to lock a file, which the converter cannot undo. Asking would not help.
  const odt = writeZip(await partsOf({ "encrypted-package": "x" }));
  assert.throws(
    () => formatOf("document", "odt", odt),
    (err) => err.code === "sealed" && /Take it off/.test(err.message),
  );
});

test("a file is only written when it has its main part", async () => {
  assert.throws(() => checkWritten("docx", new Uint8Array()), /empty/);
  const other = writeZip(await partsOf({ "word/styles.xml": "<a/>" }));
  assert.throws(() => checkWritten("docx", other), /without its text/);
});

const LINKS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const linksTo = (...targets) =>
  `<Relationships>${targets.map(([type, to]) => `<Relationship Id="r" Type="${LINKS}/${type}" Target="${to}"/>`).join("")}</Relationships>`;
const DOCUMENT = {
  "[Content_Types].xml": "<Types/>",
  "_rels/.rels": linksTo(["officeDocument", "word/document.xml"]),
  "word/document.xml":
    '\ufeff<?xml version="1.0"?>\n<w:document a="1 > 0"><!-- a < b --><w:p/><w:t>a &amp; b</w:t></w:document>\n',
};
const isWholeWith = async (changes) =>
  isWhole(await partsOf({ ...DOCUMENT, ...changes }));

test("a damaged file is not opened, wherever the damage is", async () => {
  assert.equal(await isWholeWith({}), true);
  for (const text of [
    "",
    "<w:document><w:p><w:r>",
    "<w:document><w:p></w:r></w:document>",
    "<w:document><w:t>a & b</w:t></w:document>",
    '<w:document a="1></w:document>',
    "<w:document></w:document><w:document/>",
    "<!DOCTYPE d [<!ENTITY a 'b'>]><w:document/>",
  ])
    assert.equal(await isWholeWith({ "word/document.xml": text }), false, text);
  assert.equal(await isWholeWith({ "word/styles.xml": "<a>" }), false);
  // Nothing that the editors read.
  assert.equal(await isWholeWith({ "customXml/item1.xml": "<a>" }), true);
});

test("a file without its text, a sheet or a slide is not opened", async () => {
  const gone = linksTo(["officeDocument", "word/other.xml"]);
  assert.equal(await isWholeWith({ "_rels/.rels": gone }), false);
  const book = (...links) => ({
    "_rels/.rels": linksTo(["officeDocument", "/xl/workbook.xml"]),
    "xl/workbook.xml": "<workbook/>",
    "xl/_rels/workbook.xml.rels": linksTo(...links),
    "xl/worksheets/sheet1.xml": "<worksheet/>",
  });
  const first = ["worksheet", "worksheets/sheet1.xml"];
  assert.equal(await isWholeWith(book(first)), true);
  // Many programs leave links to pictures that are gone.
  assert.equal(await isWholeWith(book(first, ["image", "NULL"])), true);
  // The converter writes this one itself.
  const stray = ["officeDocument", "xl/workbook.xml"];
  assert.equal(await isWholeWith(book(first, stray)), true);
  const second = ["worksheet", "worksheets/sheet2.xml"];
  assert.equal(await isWholeWith(book(first, second)), false);
});

test("programs are taken out, and nothing points to them any more", async () => {
  const parts = await partsOf({
    "[Content_Types].xml":
      '<Types><Override PartName="/xl/vbaProject.bin" ContentType="x"/><Override PartName="/xl/workbook.xml" ContentType="y"/></Types>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="r1" Target="jsaProject.bin"/><Relationship Id="r2" Target="a.xml"/></Relationships>',
    "xl/vbaProject.bin": "program",
    "xl/jsaProject.bin": "program",
    "xl/workbook.xml": "<workbook/>",
  });
  assert.equal(await takeOutMacros(parts), true);
  assert.deepEqual(
    [...parts.keys()].filter((n) => /Project/.test(n)),
    [],
  );
  assert.doesNotMatch(await textIn(parts, "[Content_Types].xml"), /vba/);
  assert.equal(
    await textIn(parts, "xl/_rels/workbook.xml.rels"),
    '<Relationships><Relationship Id="r2" Target="a.xml"/></Relationships>',
  );
  assert.equal(await takeOutMacros(parts), false);
});

const book = (cells, more = {}) =>
  partsOf({
    "[Content_Types].xml": "<Types></Types>",
    "xl/_rels/workbook.xml.rels": "<Relationships></Relationships>",
    "xl/worksheets/sheet1.xml": `<worksheet>${cells}</worksheet>`,
    ...more,
  });
const sheetOf = (parts) => textIn(parts, "xl/worksheets/sheet1.xml");

test("words in cells go into the list of the file", async () => {
  const parts = await book(
    '<c r="A1" s="3" t="inlineStr"><is><t>One</t></is></c><c r="B1" t="inlineStr"><is><t>Two</t></is></c><c r="C1" t="inlineStr"><is><t>One</t></is></c><c r="D1"><v>4</v></c>',
  );
  assert.equal(await rewriteCells(parts), true);
  assert.equal(
    await sheetOf(parts),
    '<worksheet><c r="A1" s="3" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>0</v></c><c r="D1"><v>4</v></c></worksheet>',
  );
  assert.match(
    await textIn(parts, "xl/sharedStrings.xml"),
    /<si[^>]*><t>One<\/t><\/si><si[^>]*><t>Two<\/t><\/si><\/sst>$/,
  );
  assert.match(await textIn(parts, "[Content_Types].xml"), /sharedStrings/);
  assert.match(
    await textIn(parts, "xl/_rels/workbook.xml.rels"),
    /Target="\/xl\/sharedStrings.xml"/,
  );
});

test("a list that is there already goes on, also with other names", async () => {
  const parts = await book(
    '<x:c r="A1" t="s"><x:v>1</x:v></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>New</x:t></x:is></x:c>',
    {
      "xl/_rels/workbook.xml.rels":
        '<Relationships><Relationship Id="r9" Type="http://a/relationships/sharedStrings" Target="strings.xml"/></Relationships>',
      "xl/strings.xml":
        '<x:sst count="9" uniqueCount="2"><x:si><x:t>a</x:t></x:si><x:si><x:t>b</x:t></x:si></x:sst>',
    },
  );
  await rewriteCells(parts);
  assert.match(await sheetOf(parts), /<x:c r="B1" t="s"><x:v>2<\/x:v><\/x:c>/);
  assert.match(
    await textIn(parts, "xl/strings.xml"),
    /^<x:sst *>.*b<\/x:t><\/x:si><si[^>]*><t>New<\/t><\/si><\/x:sst>$/,
  );
  assert.equal(parts.has("xl/sharedStrings.xml"), false);
});

test("each error stays the one it is", async () => {
  const parts = await book(
    '<c r="A1" t="e"><f>1/0</f><v>#DIV/0!</v></c><c r="B1" t="e"><v>#REF!</v></c>',
  );
  await rewriteCells(parts);
  assert.equal(
    await sheetOf(parts),
    '<worksheet><c r="A1"><f>1/0</f></c><c r="B1"><f>#REF!</f></c></worksheet>',
  );
});

test("an error inside a formula for many cells is left alone", async () => {
  const cells =
    '<c r="A1"><f t="array" ref="A1:B1">X()</f><v>1</v></c><c r="B1" t="e"><v>#REF!</v></c>';
  const parts = await book(cells);
  await rewriteCells(parts);
  assert.equal(await sheetOf(parts), `<worksheet>${cells}</worksheet>`);
});

test("a date in words becomes the number that spreadsheets use", async () => {
  const parts = await book(
    '<c r="A1" s="1" t="d"><v>2026-01-02</v></c><c r="B1" t="d"><v>2026-01-02T12:00:00</v></c><c r="C1" t="d"><v>soon</v></c>',
  );
  await rewriteCells(parts);
  assert.equal(
    await sheetOf(parts),
    '<worksheet><c r="A1" s="1"><v>46024</v></c><c r="B1"><v>46024.5</v></c><c r="C1" t="d"><v>soon</v></c></worksheet>',
  );
});

test("a spreadsheet the converter can read is not touched", async () => {
  const parts = await book('<c r="A1" t="str"><v>a</v></c><c r="B1"/>');
  const before = parts.get("xl/worksheets/sheet1.xml");
  assert.equal(await rewriteCells(parts), false);
  assert.equal(parts.get("xl/worksheets/sheet1.xml"), before);
});

test("symbols are written as letters, except those that HQ has a font for", async () => {
  const parts = await partsOf({
    "word/document.xml":
      '<w:r><w:sym w:font="A" w:char="260e"/></w:r><w:r><w:sym w:font="Wingdings" w:char="F0FE"/></w:r><w:r><w:sym w:font="Wingdings" w:char="F0A7"/></w:r>',
  });
  assert.equal(await writeSymbolsOut(parts), true);
  assert.equal(
    await textIn(parts, "word/document.xml"),
    '<w:r><w:t>&#x260e;</w:t></w:r><w:r><w:t>&#x2611;</w:t></w:r><w:r><w:sym w:font="Wingdings" w:char="F0A7"/></w:r>',
  );
});

test("each letter of Wingdings has its own sign", () => {
  const signs = { 40: "☎", 74: "☺", 105: "♓", 149: "➓", 194: "🕛" };
  Object.assign(signs, { 224: "→", 251: "✗", 254: "☑", 252: null });
  for (const [code, sign] of Object.entries(signs)) {
    assert.equal(signOf(Number(code)), sign);
    assert.equal(signOf(0xf000 + Number(code)), sign);
  }
});

test("the arrows that PowerPoint makes are arrows, and words stay words", async () => {
  const run = (letter, font = '<a:sym typeface="Wingdings" charset="2"/>') =>
    `<a:r><a:rPr>${font}</a:rPr><a:t>${letter}</a:t></a:r>`;
  const parts = await partsOf({
    "ppt/slides/slide1.xml":
      run("à") + run(" déjà vu") + run("à", "") + run("J") + run("a"),
  });
  assert.equal(await writeSymbolsOut(parts), true);
  assert.equal(
    await textIn(parts, "ppt/slides/slide1.xml"),
    run("→") + run(" déjà vu") + run("à", "") + run("☺") + run("a"),
  );
});

test("RTF keeps its letters and its other bytes", () => {
  const rewritten = rewriteRtf(
    Uint8Array.from([...bytesOf("\\u-30050? \\u8364? "), 0x80, 0xe4]),
  );
  assert.deepEqual(
    [...rewritten],
    [...bytesOf("\\u35486? \\u8364? "), 0x80, 0xe4],
  );
});
