import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { extractText } from "../files/extract.mjs";
import { createReader } from "../files/reading/thread.mjs";
import { makePdf } from "./makePdf.mjs";

const zip = (parts) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(parts).map(([n, x]) => [n, strToU8(x)]),
      ),
    ),
  );
const textOf = (ext, bytes) => extractText({ kind: "document", ext }, bytes);

test("a document gives its paragraphs, then what is above and below the pages", async () => {
  const bytes = zip({
    "word/header1.xml": "<w:p><w:t>Fernquill</w:t></w:p>",
    "word/document.xml":
      "<w:p><w:t>Rent &amp; bills</w:t></w:p><w:p><w:t>Due</w:t><w:tab/><w:t>Monday</w:t></w:p>",
  });
  const text = await textOf("docx", bytes);
  assert.equal(text, "Rent & bills\nDue Monday\n\nFernquill");
  assert.equal(await textOf("dotx", bytes), text);
});

test("a sheet gives its rows under the name of the sheet", async () => {
  const text = await textOf(
    "xlsx",
    zip({
      "xl/workbook.xml": '<sheet name="Costs &lt;2026&gt;" sheetId="1"/>',
      "xl/sharedStrings.xml": "<si><t>Paint</t></si>",
      "xl/worksheets/sheet1.xml":
        '<row><c t="s"><v>0</v></c><c><v>42</v></c></row><row><c t="inlineStr"><is><t>Brushes</t></is></c></row>',
    }),
  );
  assert.equal(text, "# Costs <2026>\nPaint\t42\nBrushes");
});

test("slides come in the order of their numbers, with the notes", async () => {
  const text = await textOf(
    "pptx",
    zip({
      "ppt/slides/slide10.xml": "<a:p><a:t>Last</a:t></a:p>",
      "ppt/slides/slide2.xml": "<a:p><a:t>First</a:t></a:p>",
      "ppt/notesSlides/notesSlide2.xml": "<a:p><a:t>Smile</a:t></a:p>",
    }),
  );
  assert.equal(text, "# Slide 1\nFirst\nNotes: Smile\n\n# Slide 2\nLast");
});

test("RTF gives the words and their accents", async () => {
  const text = await textOf(
    "rtf",
    Buffer.from(
      "{\\rtf1{\\fonttbl{\\f0 Arial;}}\\f0 Caf\\'e9 \\u8364?5\\par fine}",
      "latin1",
    ),
  );
  assert.equal(text, "Café €5\nfine");
});

test("old office files and pictures give nothing, and no error", async () => {
  assert.equal(await textOf("doc", Buffer.from("anything")), "");
  assert.equal(await textOf("png", Buffer.from("anything")), "");
});

test("a damaged file fails by itself, and the next one is read", async () => {
  const reader = createReader({ longestMs: 30_000 });
  for (const ext of ["pdf", "docx"])
    await assert.rejects(reader.read({ ext, bytes: Buffer.from("no file") }));
  const bytes = makePdf({ pages: ["Fine"] });
  assert.match(await reader.read({ ext: "pdf", bytes }), /Fine/);
  await reader.end();
});

test("a file made to take minutes is given up, and the server answers meanwhile", async () => {
  // About a kilobyte, which every search for the end of a tag goes through again.
  const bytes = zip({ "xl/sharedStrings.xml": "<si>".repeat(400_000) });
  assert.ok(bytes.length < 5_000);
  const reader = createReader({ longestMs: 700 });
  let beats = 0;
  const heart = setInterval(() => beats++, 20);
  const started = Date.now();
  await assert.rejects(reader.read({ ext: "xlsx", bytes }), /took too long/);
  clearInterval(heart);
  // Not the minutes it would take, also when starting the thread takes a while.
  assert.ok(Date.now() - started < 30_000);
  assert.ok(beats > 5, `${beats} beats`);
  const next = zip({ "word/document.xml": "<w:p>Next</w:p>" });
  assert.equal(await textOf("docx", next), "Next");
  await reader.end();
});
