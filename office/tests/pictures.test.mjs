import assert from "node:assert/strict";
import { test } from "node:test";
import { hideLinked } from "../src/files/linked.js";
import { createPictures } from "../src/files/pictures.js";
import { putBack } from "../src/files/putBack.js";
import { hideMetafiles, labelOf, withStandIns } from "../src/files/standIns.js";
import { unpack } from "../src/files/zip.js";
import { partsOf, textIn } from "./parts.mjs";

const bytes = (text) => new TextEncoder().encode(text);

test("metafiles are hidden from the converter, and only those", async () => {
  const parts = await partsOf({
    "word/media/a.wmf": "meta",
    "word/media/b.png": "png",
  });
  const hidden = await hideMetafiles(parts);
  assert.deepEqual([...hidden.keys()], ["word/media/a.wmf"]);
  assert.equal(
    labelOf(await unpack(parts.get("word/media/a.wmf"))),
    "word/media/a.wmf",
  );
  assert.equal(await textIn(parts, "word/media/b.png"), "png");
});

test("only drawings get a stand-in when a file is written", () => {
  const given = withStandIns([
    { name: "a.svg", bytes: bytes("<svg/>") },
    { name: "b.png", bytes: bytes("png") },
  ]);
  assert.deepEqual(
    given.map(([name, picture]) => [name, labelOf(picture)]),
    [
      ["a.svg", "a.svg"],
      ["b.png", null],
    ],
  );
});

test("the real drawing comes back for new programs, and a PNG for old ones", async () => {
  const drawing = { name: "a.svg", bytes: bytes("<svg/>") };
  const [[, standIn]] = withStandIns([drawing]);
  const parts = await partsOf({
    "[Content_Types].xml": '<Types><Default Extension="xml"/></Types>',
    "ppt/slides/slide1.xml":
      '<a:blip r:embed="r1"><a:extLst><a:ext uri="{9}"><asvg:svgBlip xmlns:asvg="x" r:embed="r2"></asvg:svgBlip></a:ext></a:extLst></a:blip>',
    "ppt/slides/_rels/slide1.xml.rels":
      '<Relationships><Relationship Id="r1" Target="../media/image1.svg"/><Relationship Id="r2" Target="../media/media1.svg"/><Relationship Id="r3" Target="../media/other.png"/></Relationships>',
    "ppt/media/image1.svg": standIn,
    "ppt/media/media1.svg": standIn,
    "ppt/media/other.png": "png",
  });
  await putBack(parts, [drawing]);
  assert.deepEqual(
    [...parts.keys()].filter((name) => name.includes("media")).sort(),
    [
      "ppt/media/image1-drawing.png",
      "ppt/media/media1.svg",
      "ppt/media/other.png",
    ],
  );
  assert.equal(await textIn(parts, "ppt/media/media1.svg"), "<svg/>");
  assert.match(
    await textIn(parts, "ppt/slides/_rels/slide1.xml.rels"),
    /Id="r1" Target="..\/media\/image1-drawing.png".*Id="r2" Target="..\/media\/media1.svg".*other.png/,
  );
  const types = await textIn(parts, "[Content_Types].xml");
  assert.match(types, /Extension="png" ContentType="image\/png"/);
  assert.match(types, /Extension="svg" ContentType="image\/svg\+xml"/);
});

test("a picture that could not be shown is in the saved file as it was", async () => {
  const shown = {
    name: "image1.png",
    bytes: bytes("grey box"),
    original: { ext: "wmf", bytes: bytes("meta") },
  };
  const [[, standIn]] = withStandIns([shown]);
  const parts = await partsOf({
    "[Content_Types].xml": "<Types></Types>",
    "word/document.xml": '<a:blip r:embed="r1"/>',
    "word/_rels/document.xml.rels":
      '<Relationships><Relationship Id="r1" Target="media/image1.png"/></Relationships>',
    "word/media/image1.png": standIn,
  });
  await putBack(parts, [shown]);
  assert.equal(await textIn(parts, "word/media/image1.wmf"), "meta");
  assert.equal(parts.has("word/media/image1.png"), false);
  assert.match(
    await textIn(parts, "word/_rels/document.xml.rels"),
    /media\/image1.wmf/,
  );
});

test("a metafile is in the saved file, not the drawing the editor showed", async () => {
  const shown = {
    name: "a.svg",
    bytes: bytes("<svg/>"),
    original: { ext: "emf", bytes: bytes("meta") },
  };
  const [[, standIn]] = withStandIns([shown]);
  const parts = await partsOf({
    "[Content_Types].xml": "<Types></Types>",
    "word/document.xml":
      '<a:blip r:embed="r1"><a:extLst><a:ext uri="{9}"><asvg:svgBlip r:embed="r2"/></a:ext></a:extLst></a:blip>',
    "word/_rels/document.xml.rels":
      '<Relationships><Relationship Id="r1" Target="media/image1.svg"/><Relationship Id="r2" Target="media/media1.svg"/></Relationships>',
    "word/media/image1.svg": standIn,
    "word/media/media1.svg": standIn,
  });
  await putBack(parts, [shown]);
  assert.deepEqual(
    [...parts.keys()].filter((name) => name.includes("media")),
    ["word/media/image1.emf"],
  );
  assert.equal(
    await textIn(parts, "word/document.xml"),
    '<a:blip r:embed="r1"><a:extLst></a:extLst></a:blip>',
  );
  assert.equal(
    await textIn(parts, "word/_rels/document.xml.rels"),
    '<Relationships><Relationship Id="r1" Target="media/image1.emf"/></Relationships>',
  );
});

test("the converter gets no link to a picture elsewhere, and the saved file has it again", async () => {
  const link =
    '<Relationship Id="r1" Type="http://x/relationships/image" Target="https://example.com/a.png?b=1&amp;c=$&amp;" TargetMode="External"/>';
  const page =
    '<Relationship Id="r2" Type="http://x/relationships/hyperlink" Target="https://example.com" TargetMode="External"/>';
  const parts = await partsOf({
    "word/_rels/document.xml.rels": `<Relationships>${link}${page}</Relationships>`,
  });
  const hidden = await hideLinked(parts);
  const links = await textIn(parts, "word/_rels/document.xml.rels");
  assert.doesNotMatch(links, /a\.png/);
  assert.ok(links.includes(page));
  const label = labelOf(await unpack(parts.get("word/media/linked-1.png")));
  const shown = { name: "image1.png", original: hidden.get(label) };

  // What the converter writes for it.
  const [[, standIn]] = withStandIns([shown]);
  const saved = await partsOf({
    "[Content_Types].xml": "<Types></Types>",
    "word/document.xml": '<a:blip r:embed="r7"/><a:blip r:embed="r8"/>',
    "word/_rels/document.xml.rels":
      '<Relationships><Relationship Id="r7" Type="http://x/relationships/image" Target="media/image1.png"/><Relationship Id="r8" Target="media/b.png"/></Relationships>',
    "word/media/image1.png": standIn,
    "word/media/b.png": "png",
  });
  await putBack(saved, [shown]);
  assert.equal(
    await textIn(saved, "word/document.xml"),
    '<a:blip r:link="r7"/><a:blip r:embed="r8"/>',
  );
  assert.ok(
    (await textIn(saved, "word/_rels/document.xml.rels")).includes(
      link.replace("r1", "r7"),
    ),
  );
  assert.equal(saved.has("word/media/image1.png"), false);
});

test("a copied picture is good in another file, and is not in its own file twice", async () => {
  const sent = [];
  const hq = { ask: async (what, { name }) => sent.push([what, name]) };
  const here = createPictures(hq);
  here.add({ name: "image1.png", bytes: bytes("a picture") });
  const text = here.dataUrlOf("image1.png");
  assert.equal(here.withDataUrl(text).name, "image1.png");
  assert.equal(here.dataUrlOf("other.png"), null);

  const there = createPictures(hq);
  assert.equal(there.withDataUrl(text), null);
  const { name } = await there.insert(await (await fetch(text)).blob());
  assert.deepEqual(sent, [["putMedia", name]]);
  const [put] = there.all();
  assert.equal(new TextDecoder().decode(put.bytes), "a picture");
});
