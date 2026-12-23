import assert from "node:assert/strict";
import { test } from "node:test";
import { createChartData } from "../src/editor/chartData.js";
import { withoutLoss } from "../src/editor/keepOthers.js";
import { waitForLine } from "../src/editor/lockedLine.js";
import { mendSwitchingOff } from "../src/editor/plainLooks.js";
import { mendWritingOn } from "../src/editor/writeOn.js";
import { rightLevels } from "../src/files/levels.js";

/* What is mended in the editor for documents, with small stand-ins for its insides. */

/** A piece of text whose style may be bold. */
function pieces(isBoldStyle) {
  class ParaRun {
    Pr = {};
    Paragraph = { TextPr: { SetBold: (on) => this.ends.push(on) } };
    ends = [];
    isEnd = false;
    SetBold(on) {
      this.Pr.Bold = on;
    }
    Get_CompiledPr() {
      return { Bold: this.Pr.Bold ?? isBoldStyle };
    }
    IsParaEndRun() {
      return this.isEnd;
    }
    Apply_TextPr(look) {
      if (look.Bold !== undefined) this.SetBold(look.Bold);
    }
  }
  mendSwitchingOff({ AscCommonWord: { ParaRun } });
  return ParaRun;
}

test("bold off leaves nothing behind where the words are plain anyway", () => {
  const piece = new (pieces(false))();
  piece.Apply_TextPr({ Bold: true });
  assert.equal(piece.Pr.Bold, true);
  piece.Apply_TextPr({ Bold: false });
  assert.equal(piece.Pr.Bold, undefined);
});

test("bold off is noted in a heading, which would be bold without it", () => {
  const piece = new (pieces(true))();
  piece.Apply_TextPr({ Bold: false });
  assert.equal(piece.Pr.Bold, false);
});

test("the next paragraph does not begin with a note either", () => {
  const end = new (pieces(false))();
  end.isEnd = true;
  end.Apply_TextPr({ Bold: false });
  assert.deepEqual(end.ends, [undefined]);
});

/** A document with a picture in it, which is selected. */
function withPicture({ isInline = true, isShape = false } = {}) {
  const did = [];
  class CDocument {
    DrawingObjects = {
      selection: {},
      selectedObjects: [
        {
          isImage: () => !isShape,
          isChart: () => false,
          parent: {
            IsInline: () => isInline,
            GoToText: (before) => did.push(before ? "before" : "behind"),
          },
        },
      ],
      resetSelection() {
        this.selectedObjects = [];
      },
    };
    EnterText(text) {
      did.push(text);
    }
    AddNewParagraph() {
      did.push("enter");
    }
    MoveCursorLeft() {
      did.push("left");
    }
    MoveCursorRight() {
      did.push("right");
    }
    UpdateSelection() {}
    UpdateInterface() {}
  }
  mendWritingOn({ AscCommonWord: { CDocument } });
  return { document: new CDocument(), did };
}

test("typing goes on behind a picture that was just put in", () => {
  const { document, did } = withPicture();
  document.EnterText("a");
  document.EnterText("b");
  assert.deepEqual(did, ["behind", "a", "b"]);
});

test("enter and the arrows leave a picture, too", () => {
  for (const [key, all] of [
    ["AddNewParagraph", ["behind", "enter"]],
    ["MoveCursorRight", ["behind"]],
    ["MoveCursorLeft", ["before"]],
  ]) {
    const { document, did } = withPicture();
    document[key]();
    assert.deepEqual(did, all, key);
  }
});

test("a floating picture is moved by the arrows, and a shape is written in", () => {
  const floating = withPicture({ isInline: false });
  floating.document.MoveCursorRight();
  assert.deepEqual(floating.did, ["right"]);
  const shape = withPicture({ isShape: true });
  shape.document.EnterText("a");
  assert.deepEqual(shape.did, ["a"]);
});

test("the numbers of a chart count as not saved until its window closes", () => {
  const sent = [];
  const core = {
    isOpenedFrameEditor: true,
    _saveCheck() {
      return !this.isOpenedFrameEditor;
    },
    _autoSaveInner() {
      if (!this.isOpenedFrameEditor) sent.push("all");
    },
    asc_editChartDrawingObject() {
      this.isOpenedFrameEditor = false;
    },
  };
  let closed = 0;
  const handler = () => {
    closed++;
    core.asc_editChartDrawingObject();
  };
  const document = { UpdateChart() {} };
  const frame = { DE: { getController: () => ({ handler }) } };
  const chart = createChartData({ core, frame, document });

  // The rest of the file goes on, and the window is still open.
  assert.equal(core._saveCheck(), true);
  core._autoSaveInner();
  assert.deepEqual(sent, ["all"]);
  assert.equal(core.isOpenedFrameEditor, true);

  // Nothing was changed in it, so it stays.
  chart.finish();
  assert.equal(closed, 0);
  document.UpdateChart();
  assert.equal(chart.isChanged(), true);
  chart.finish();
  assert.equal(closed, 1);
  assert.equal(chart.isChanged(), false);
});

test("a level with letters is not written as one with numbers", () => {
  const level = (legal) =>
    `<w:lvl w:ilvl="1" >${legal}<w:numFmt w:val="lowerLetter" /></w:lvl>`;
  assert.equal(rightLevels(level('<w:isLgl w:val="false" />')), level(""));
  // Said on purpose, for 1.1 below a chapter in roman numbers.
  for (const yes of ['<w:isLgl w:val="true" />', "<w:isLgl/>"])
    assert.equal(rightLevels(level(yes)), level(yes));
});

/** A change as the editor lists them: one thing that goes in or out of another. */
const change = (place, what, Pos, Add) => ({
  Items: [what],
  Pos,
  Add,
  IsContentChange: () => true,
  GetClass: () => place,
});

test("undo leaves the words that somebody else typed since", () => {
  // Ana made "b" of "abc" bold, so the line is in three pieces. Ben typed "!" in the last.
  const line = { Content: [] };
  const [first, bold, last] = ["a", "b", "c!"].map((text) => ({
    Content: [...text],
  }));
  line.Content.push(first, bold, last);
  const undo = [
    change(line, last, 2, false),
    change(last, "c", 0, false),
    change(line, bold, 1, false),
    change(bold, "b", 0, false),
    change(first, "b", 1, true),
    change(first, "c", 2, true),
  ];
  const done = withoutLoss({ changes: undo, theirs: new Set([last]) });
  assert.equal(done.length, 5);
  assert.ok(!done.some((one) => one.Items[0] === last));
  // Without anything of others the piece goes, as it did.
  assert.equal(withoutLoss({ changes: undo, theirs: new Set() }).length, 6);
});

test("what stays moves the places of what is undone after it", () => {
  const line = { Content: [] };
  const kept = { Content: ["!"] };
  const other = { Content: [] };
  const undo = [change(line, kept, 1, false), change(line, other, 1, false)];
  const [only] = withoutLoss({ changes: undo, theirs: new Set([kept]) });
  assert.equal(only.Items[0], other);
  assert.equal(only.Pos, 2);
});

test("letters wait while an agent has the line, but not for long", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  let isLocked = true;
  const Lock = { Is_Locked: () => isLocked };
  const mustWait = waitForLine({ GetCurrentParagraph: () => ({ Lock }) });
  const key = (key) => ({ key });
  assert.equal(mustWait(key("a")), true);
  assert.equal(mustWait(key("ArrowLeft")), false);
  t.mock.timers.tick(5_000);
  assert.equal(mustWait(key("a")), false);
  isLocked = false;
  assert.equal(mustWait(key("a")), false);
  isLocked = true;
  assert.equal(mustWait(key("Enter")), true);
});
