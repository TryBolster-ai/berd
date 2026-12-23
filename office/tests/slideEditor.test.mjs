import assert from "node:assert/strict";
import { test } from "node:test";
import { clickIntoPlaces } from "../src/editor/slideClicks.js";
import { addSlideKeys } from "../src/editor/slideKeys.js";
import { keepPastedLists } from "../src/editor/slideLists.js";

/** An editor with one slide, writing down what it is told to do. */
function deck() {
  const did = [];
  const does = (name) => () => void did.push(name);
  const now = { inText: false, selected: 1, inList: false };
  const heard = {};
  let listener;
  const frame = {
    AscCommon: { align_Center: "center", align_Right: "right" },
    addEventListener: (_, listen) => {
      listener = listen;
    },
  };
  const core = {
    asc_registerCallback: (name, hear) => {
      heard[name] = hear;
    },
    put_ListType: (...list) => did.push(`list ${list}`),
    put_PrAlign: (to) => did.push(to),
    put_TextPrStrikeout: (isOn) => did.push(`strike ${isOn}`),
    FontSizeIn: does("larger"),
    AddSlide: does("new slide"),
    WordControl: {
      m_oLogicDocument: {
        GetCurrentSlide: () => ({
          graphicObjects: {
            selectedObjects: Array(now.selected),
            getTargetDocContent: () => (now.inText ? {} : null),
          },
        }),
        IsFocusOnThumbnails: () => now.inList,
        bringForward: does("forward"),
        bringToFront: does("front"),
        canGroup: () => true,
        groupShapes: does("group"),
        GetCalculatedTextPr: () => ({ Strikeout: true }),
        MoveCursorLeft: (_, isAHair) => did.push(`left, a hair: ${isAHair}`),
      },
    },
  };
  addSlideKeys({ core, frame });
  /** @returns whether the editor still gets the key itself */
  const press = (code, more) => {
    let isLeft = true;
    listener({
      code,
      metaKey: true,
      target: { id: "area_id" },
      preventDefault: () => {},
      stopImmediatePropagation: () => {
        isLeft = false;
      },
      ...more,
    });
    return isLeft;
  };
  return { did, now, press, heard };
}

test("keys move what is selected, and stay with the text while somebody writes", () => {
  const { did, now, press } = deck();
  assert.equal(press("ArrowUp"), false);
  press("ArrowUp", { shiftKey: true });
  press("KeyG", { altKey: true });
  assert.deepEqual(did, ["forward", "front", "group"]);
  now.inText = true;
  assert.equal(press("ArrowUp"), true);
  assert.equal(press("KeyE", { shiftKey: true }), false);
  now.inList = true;
  assert.equal(press("ArrowUp"), true, "moves the slide in the list");
  assert.deepEqual(did.slice(3), ["center"]);
});

test("Ctrl+M makes a slide while somebody writes, and Cmd+M belongs to the Mac", () => {
  const { did, now, press } = deck();
  now.inText = true;
  assert.equal(press("KeyM", { metaKey: false, ctrlKey: true }), false);
  assert.equal(press("KeyM"), true);
  now.inList = true;
  assert.equal(press("KeyM", { metaKey: false, ctrlKey: true }), true);
  assert.deepEqual(did, ["new slide"], "in the list the editor does it");
});

test("keys for the size of letters and for striking them out", () => {
  const { did, now, press } = deck();
  now.inText = true;
  press("Period", { shiftKey: true });
  press("KeyX", { shiftKey: true });
  assert.equal(press("KeyX"), true, "cuts");
  assert.deepEqual(did, ["larger", "strike false"]);
});

test("an arrow with Shift moves a thing by a hair, and selects in a text", () => {
  const { did, now, press } = deck();
  const nudge = () => press("ArrowLeft", { metaKey: false, shiftKey: true });
  assert.equal(nudge(), false);
  assert.equal(press("ArrowLeft", { metaKey: false }), true, "a whole step");
  now.inText = true;
  assert.equal(nudge(), true);
  assert.deepEqual(did, ["left, a hair: true"]);
});

test("the key for a list takes it away again", () => {
  const { did, press, heard } = deck();
  press("Digit8", { shiftKey: true });
  heard.asc_onListType({ get_ListType: () => 0, get_ListSubType: () => 1 });
  press("Digit8", { shiftKey: true });
  press("Digit7", { shiftKey: true });
  assert.deepEqual(did, ["list 0,1", "list 0,-1", "list 1,1"]);
});

test("a click in the empty part of a place counts, but not in a show", () => {
  class CShape {}
  Object.assign(CShape.prototype, {
    isPlaceholder: () => true,
    hitInTextRect: () => false,
    hitInTextRectWord: (x) => x < 10,
    getDrawingObjectsController: () => ({ isSlideShow: () => isShow }),
  });
  let isShow = false;
  clickIntoPlaces({ frame: { AscFormat: { CShape } } });
  const place = new CShape();
  assert.equal(place.hitInTextRect(5, 5), true);
  assert.equal(place.hitInTextRect(50, 5), false);
  isShow = true;
  assert.equal(place.hitInTextRect(5, 5), false);
});

/** A piece of HTML, only as far as the lists need it. */
const element = (localName, parentElement = null) => ({
  localName,
  parentElement,
  matches: (names) => names.split(", ").includes(localName),
  closest(names) {
    return this.matches(names) ? this : (parentElement?.closest(names) ?? null);
  },
});

test("a pasted list keeps its bullets, numbers and levels", () => {
  const line = {
    Pr: {},
    Set_PresentationLevel(level) {
      this.Pr.Lvl = level;
    },
    Add_PresentationNumbering(bullet) {
      this.bullet = bullet;
      this.Pr.Ind = { Left: 9 };
    },
    Set_Ind(ind) {
      this.Pr.Ind = ind;
    },
  };
  class PasteProcessor {
    _Execute() {
      return "as before";
    }
  }
  class CSelectedContent {}
  const frame = {
    AscCommon: { PasteProcessor },
    AscCommonWord: { CSelectedContent },
    AscFormat: { fGetPresentationBulletByNumInfo: (info) => info },
    Node: { TEXT_NODE: 3 },
    getComputedStyle: () => ({ listStyleType: "lower-alpha" }),
  };
  keepPastedLists({ frame });
  const outer = element("li", element("ul"));
  const text = (parentElement) => ({
    nodeType: 3,
    nodeValue: "Two a",
    parentElement,
  });
  const boxes = [{ txBody: { content: { GetLastParagraph: () => line } } }];
  const paste = (node) =>
    new PasteProcessor()._Execute(node, {}, false, false, false, boxes);
  assert.equal(paste(text(element("p"))), "as before");
  assert.deepEqual(line.Pr, {}, "no list");
  paste(text(element("b", element("li", element("ol", outer)))));
  assert.deepEqual(line.bullet, { Type: 1, SubType: 6 });
  assert.deepEqual(line.Pr, { Lvl: 1, Ind: { Left: 18, FirstLine: -9 } });
});
