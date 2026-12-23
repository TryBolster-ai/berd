import assert from "node:assert/strict";
import { test } from "node:test";
import { fitText } from "../src/commands/slides/inside.js";
import { deck, startWith } from "../src/commands/slides/names.js";
import { columnsFor } from "../src/commands/slides/numbers.js";
import { fillPlaces } from "../src/editor/slideInserts.js";
import { lightNotes } from "../src/editor/slideNotes.js";

/* What makes a slide look finished: things in the places of the layout, text and tables
   that fit, and notes that can be read when HQ is dark. */

test("what comes from the toolbar goes into the empty place for it", () => {
  const got = [];
  const show = {
    addChart: (...what) => got.push(what),
    Add_FlowTable: (...what) => got.push(what),
    addImages: (...what) => got.push(what),
    GetCurrentSlide: () => ({
      getPlaceholdersControls: () => [
        { id: "picture", buttons: [0] },
        { id: "text", buttons: [3, 2, 0] },
      ],
    }),
  };
  const core = {
    WordControl: { m_oLogicDocument: show },
    _createSmartArt: (...what) => got.push(what),
  };
  const PlaceholderButtonType = { Image: 0, Chart: 2, Table: 3, SmartArt: 6 };
  fillPlaces({ core, frame: { AscCommon: { PlaceholderButtonType } } });
  show.addChart(5, true);
  show.Add_FlowTable(2, 3, "the button in it");
  show.addImages(["one"]);
  show.addImages(["one", "two"]);
  core._createSmartArt("steps");
  const places = got.map((what) => what.at(-1)?.id ?? what.at(-1));
  assert.deepEqual(places, [
    "text",
    "the button in it",
    "picture",
    ["one", "two"],
    undefined,
  ]);
});

test("dark notes are drawn light when HQ is dark, and coloured ones stay", () => {
  const drawn = [];
  const GlobalSkin = { Type: "dark" };
  const show = {
    Notes_Draw: (_, page) => {
      page.b_color1(30, 28, 26, 255);
      page.b_color1(200, 0, 0, 255);
    },
  };
  const screen = { GetTargetColor: () => ({ R: 30, G: 28, B: 26 }) };
  lightNotes({
    core: {
      WordControl: { m_oLogicDocument: show, m_oDrawingDocument: screen },
    },
    frame: {
      AscCommon: {
        GlobalSkin,
        darkModeCorrectColor2: () => ({ R: 230, G: 230, B: 230 }),
      },
    },
  });
  const page = () => ({ b_color1: (...color) => drawn.push(color.join()) });
  show.Notes_Draw(0, page());
  assert.deepEqual(drawn.splice(0), ["230,230,230,255", "200,0,0,255"]);
  assert.equal(screen.GetTargetColor(false).R, 230);
  assert.equal(screen.GetTargetColor(true).R, 30, "slides stay white");
  GlobalSkin.Type = "light";
  show.Notes_Draw(0, page());
  assert.equal(drawn[0], "30,28,26,255");
});

test("a column is as wide as what it says, within reason", () => {
  assert.deepEqual(
    columnsFor([
      ["Item", "What", "Cost"],
      ["Prices from suppliers", "x".repeat(200), "$5"],
      ["Total"],
    ]),
    [21, 32, 8],
  );
});

/** A text box that is as high as its letters are large, and shrinks them to `least` of
    their size at most. */
function box({ size, lines, height, least, scale = 1 }) {
  let fontScale = scale * 100_000;
  const run = {
    GetClassType: () => "run",
    GetText: () => "words",
    Run: { Get_CompiledPr: () => ({ FontSize: size }) },
    SetFontSize: (halves) => {
      size = halves / 2;
    },
  };
  const line = {
    GetClassType: () => "paragraph",
    GetElementsCount: () => 1,
    GetElement: () => run,
  };
  const heightNow = () => (size * lines * fontScale) / 100_000;
  return {
    GetDocContent: () => ({
      GetElementsCount: () => 1,
      GetElement: () => line,
    }),
    Drawing: {
      extY: height,
      getBodyPr: () => ({ textFit: { fontScale } }),
      getTextFitType: () => 2,
      recalculate: () => {},
      checkExtentsByDocContent: () => {
        const needed = height / (size * lines);
        fontScale = Math.min(1, Math.max(needed, least)) * 100_000;
      },
      getDocContent: () => ({ GetSummaryHeight: heightNow }),
    },
    now: () => ({ size, height: heightNow() }),
  };
}

test("a long title gets smaller letters, and unreadable text is told about", () => {
  globalThis.Api = { GetPresentation: () => ({ GetAllSlides: () => [] }) };
  startWith();
  const title = box({ size: 54, lines: 4, height: 120, least: 0.9 });
  fitText(title);
  assert.ok(title.now().height <= 120 * 1.05, "fits");
  assert.ok(title.now().size >= 20 && title.now().size < 54);
  assert.equal(deck().full.length, 0);
  const text = box({ size: 24, lines: 60, height: 120, least: 0.25 });
  fitText(text);
  assert.equal(deck().full[0].thing, text);
  assert.equal(text.now().size, 24, "is not made smaller for good");
  fitText(box({ size: 24, lines: 60, height: 120, least: 0.25, scale: 0.25 }));
  assert.equal(deck().full.length, 1, "it was that full before");
  delete globalThis.Api;
});
