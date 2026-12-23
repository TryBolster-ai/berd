import assert from "node:assert/strict";
import { test } from "node:test";
import { addSheetKeys } from "../src/editor/sheetKeys.js";
import { createPastingOfValues } from "../src/editor/sheetPasting.js";

/** Every name is there, as itself. */
const anyName = () => new Proxy({}, { get: (_, name) => name });

/** An open grid. `did` lists what the editor was told to do. */
function grid({ selected = "RangeCells", isTyping = false } = {}) {
  const did = [];
  let listener;
  const frame = {
    addEventListener: (_, listen) => {
      listener = listen;
    },
    Asc: new Proxy({}, { get: anyName }),
    AscCommon: { align_Center: "center", align_Right: "right" },
  };
  const answers = {
    asc_getCellEditMode: () => isTyping,
    asc_getCellInfo: () => ({
      asc_getSelectionType: () => selected,
      asc_getXfs: () => ({ asc_getFontStrikeout: () => false }),
    }),
  };
  const core = new Proxy(answers, {
    get: (known, name) =>
      known[name] ?? ((...what) => did.push([name, ...what].join(" "))),
  });
  addSheetKeys({ core, frame, pasteValues: () => did.push("paste values") });
  /** @param keys such as "Meta+Shift+e"
      @returns whether the browser goes on with it */
  const press = (keys, { code = "", id = "area_id" } = {}) => {
    const held = keys.split("+");
    const key = held.pop();
    let isLeft = true;
    listener({
      key,
      code,
      target: { id },
      metaKey: held.includes("Meta"),
      ctrlKey: held.includes("Control"),
      shiftKey: held.includes("Shift"),
      altKey: held.includes("Alt"),
      preventDefault: () => {
        isLeft = false;
      },
      stopImmediatePropagation: () => {},
    });
    return isLeft;
  };
  return { did, press };
}

test("the keys of Google Sheets work on a Mac and in Windows", () => {
  for (const cmd of ["Meta", "Control"]) {
    const { did, press } = grid();
    press(`${cmd}+d`);
    press(`${cmd}+Shift+E`);
    press(`${cmd}+Shift+x`);
    press("Alt+≠", { code: "Equal" });
    press(`${cmd}+Alt+ª`, { code: "Digit9" });
    assert.deepEqual(did, [
      "asc_FillCells fillDown",
      "asc_setCellAlign center",
      "asc_setCellStrikeout true",
      "asc_insertInCell SUM Func true",
      "asc_hideRows",
    ]);
  }
});

test("rows and columns come and go only when whole ones are selected", () => {
  const rows = grid({ selected: "RangeRow" });
  rows.press("Meta+Alt+≠", { code: "Equal" });
  rows.press("Meta+Alt+–", { code: "Minus" });
  assert.deepEqual(rows.did, [
    "asc_insertCells InsertRows",
    "asc_deleteCells DeleteRows",
  ]);
  const cells = grid();
  assert.ok(cells.press("Meta+Alt+–", { code: "Minus" }));
  assert.deepEqual(cells.did, []);
});

test("somebody who types in a cell or a dialog keeps their keys", () => {
  const typing = grid({ isTyping: true });
  assert.ok(typing.press("Meta+d"));
  const dialog = grid();
  assert.ok(dialog.press("Meta+d", { id: "name" }));
  assert.deepEqual([...typing.did, ...dialog.did], []);
});

test("the browser still pastes when only the values are wanted", () => {
  const { did, press } = grid();
  assert.ok(press("Meta+Shift+v"));
  assert.deepEqual(did, ["paste values"]);
});

/** A clipboard with one copied cell that shows 0.33. */
function clipboard() {
  const helper = {};
  const pasted = [];
  let listener;
  class Transfer extends Map {
    setData(type, text) {
      this.set(type, text);
    }
    getData(type) {
      return this.get(type) ?? "";
    }
  }
  const frame = {
    addEventListener: (_, listen) => {
      listener = listen;
    },
    DataTransfer: Transfer,
    ClipboardEvent: class {
      constructor(_, { clipboardData }) {
        this.clipboardData = clipboardData;
      }
    },
    Asc: {
      SpecialPasteProps: class {
        asc_setProps(how) {
          this.how = how;
        }
      },
      c_oSpecialPasteProps: { pasteOnlyValues: "values" },
    },
    AscCommon: {
      c_oAscClipboardDataFormat: { Text: 1, Html: 2 },
      g_specialPasteHelper: helper,
    },
  };
  const core = {
    asc_CheckCopy(to) {
      to.pushData(1, "0.33\r\n");
      to.pushData(2, "<table>1/3</table>");
    },
  };
  const ask = createPastingOfValues({ core, frame });
  const paste = (text) => {
    const clipboardData = new Transfer([["text/plain", text]]);
    let isLeft = true;
    const stop = () => {
      isLeft = false;
    };
    listener({
      clipboardData,
      preventDefault: stop,
      stopImmediatePropagation: stop,
      target: {
        dispatchEvent: (e) => pasted.push(e.clipboardData.get("text/html")),
      },
    });
    return isLeft;
  };
  const kept = [];
  const copy = () =>
    core.asc_CheckCopy({ pushData: (_, content) => kept.push(content) });
  return { ask, copy, helper, kept, paste, pasted };
}

test("pasting values takes the copied cells themselves, not what they showed", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { ask, copy, helper, kept, paste, pasted } = clipboard();
  copy();
  assert.equal(kept.length, 2);
  ask();
  assert.ok(!paste("0.33\n"));
  assert.deepEqual(pasted, ["<table>1/3</table>"]);
  assert.equal(helper.specialPasteProps.how, "values");
});

test("text from elsewhere, and any other paste, is left to the editor", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { ask, copy, paste, pasted } = clipboard();
  copy();
  assert.ok(paste("0.33\n"));
  ask();
  assert.ok(paste("something else"));
  ask();
  t.mock.timers.tick(1_000);
  assert.ok(paste("0.33\n"));
  assert.deepEqual(pasted, []);
});
