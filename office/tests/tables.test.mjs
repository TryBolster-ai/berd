import assert from "node:assert/strict";
import { test } from "node:test";
import { hasCommas, sheetFile } from "../src/files/sheetFile.js";
import { readTable } from "../src/files/tables.js";
import { dayIn, numberIn, orderOf } from "../src/files/values.js";
import { readZip, unpack } from "../src/files/zip.js";

const bytesOf = (text) => new TextEncoder().encode(text);
const read = (text, ext = "csv") => readTable(bytesOf(text), ext);
const plain = (rows) => rows.map((row) => [...row]);

test("a text table says itself what is between its values", () => {
  assert.equal(read("a,b\n1,2").separator, ",");
  assert.equal(read("a;b\n1,5;2\n1,5;3").separator, ";");
  assert.equal(read("a\tb\n1\t2").separator, "\t");
  assert.equal(read("a|b|c\n1,5|2|3").separator, "|");
  assert.equal(read('"x;y",2\n"z",3').separator, ",");
  assert.equal(read("only one", "tsv").separator, "\t");
  // Text with commas in it, in one column.
  assert.equal(read("Name;Note\nAnn;a, b, c\nBen;d").separator, ";");
  const said = read("sep=;\na;b");
  assert.equal(said.separator, ";");
  assert.deepEqual(plain(said.rows), [["a", "b"]]);
});

test("values in quotes keep separators, quotes and new lines", () => {
  const { rows } = read('a,"b,\r\nc"\r\n"he said ""no""",\r\n,x\r\n');
  assert.deepEqual(plain(rows), [
    ["a", "b,\r\nc"],
    ['he said "no"', ""],
    ["", "x"],
  ]);
  assert.deepEqual(plain(read('a,"never closed').rows), [
    ["a", "never closed"],
  ]);
});

test("old and wide character sets are read", () => {
  const old = Uint8Array.from([0x4b, 0xe4, 0x73, 0x65]);
  assert.deepEqual(plain(readTable(old, "csv").rows), [["Käse"]]);
  const wide = new Uint8Array([
    0xff,
    0xfe,
    ...new Uint8Array(Uint16Array.from("ä\tb", (c) => c.charCodeAt(0)).buffer),
  ]);
  assert.deepEqual(plain(readTable(wide, "csv").rows), [["ä", "b"]]);
  assert.deepEqual(plain(read("\uFEFFa,b").rows), [["a", "b"]]);
});

test("only what is plainly a number becomes one", () => {
  assert.equal(numberIn("1200.5", false), 1200.5);
  assert.equal(numberIn("-3", false), -3);
  assert.equal(numberIn("1,200.50", false), 1200.5);
  assert.equal(numberIn("1.200,50", true), 1200.5);
  assert.equal(numberIn("0", false), 0);
  for (const text of ["0041", "1234567890123456", "+41 79", "1-2", "12a", ""])
    assert.equal(numberIn(text, false), null, text);
  // One and a half thousand, or one and a half.
  assert.equal(numberIn("1.500", true), null);
});

test("only what is plainly a day becomes one", () => {
  assert.deepEqual(dayIn("2025-03-31", null), { day: 45747, hasTime: false });
  assert.deepEqual(dayIn("2025-03-31 12:00", null), {
    day: 45747.5,
    hasTime: true,
  });
  assert.equal(dayIn("31.03.2025", null).day, 45747);
  assert.equal(dayIn("2025-02-31", null), null);
  assert.equal(dayIn("3/4/2025", null), null);
  assert.equal(orderOf(["3/4/2025", "3/31/2025"]), "month");
  assert.equal(orderOf(["3/4/2025", "31/3/2025"]), "day");
  assert.equal(orderOf(["3/4/2025"]), null);
  assert.equal(orderOf(["13/4/2025", "3/14/2025"]), null);
  assert.equal(dayIn("3/31/2025", "month").day, 45747);
});

test("a comma is part of numbers only where other values are kept apart by something else", () => {
  assert.equal(hasCommas(read("a;b\n1,5;2,25")), true);
  assert.equal(hasCommas(read("a;b\n1.5;2.25")), false);
  assert.equal(hasCommas(read("a\tb\n1,5\t2,25")), true);
  assert.equal(hasCommas(read("a,b\n1.5,2")), false);
});

test("a sheet made of a text table keeps zeros, long numbers and = as they are", async () => {
  const table = read(
    "Tel,Card,Sum,When,Trick\n0041,12345678901234567890,12.5,2025-03-31,=1+1\n",
  );
  const parts = readZip(await sheetFile(table.rows, false));
  const textOf = async (name) =>
    new TextDecoder().decode(await unpack(parts.get(name)));
  const sheet = await textOf("xl/worksheets/sheet1.xml");
  const shared = await textOf("xl/sharedStrings.xml");
  for (const text of ["0041", "12345678901234567890", "=1+1"])
    assert.match(shared, new RegExp(`>${text.replace("+", "\\+")}<`));
  assert.match(sheet, /<c r="C2"><v>12\.5<\/v><\/c>/);
  assert.match(sheet, /<c r="D2" s="1"><v>45747<\/v><\/c>/);
  assert.doesNotMatch(sheet, /<f>/);
});
