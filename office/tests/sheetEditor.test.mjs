import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { CHART_STEPS } from "../src/commands/sheet/charts.js";
import { put } from "../src/commands/sheet/values.js";
import { createFitting } from "../src/editor/fitting.js";
import { dropMarks } from "../src/editor/noMarks.js";
import { noticeStop } from "../src/editor/stopping.js";

/** @param rows texts, with "" for an empty cell
    @returns which rows columns were made as wide as */
function fittedRows(rows) {
  let fitted;
  const sheet = {
    getIndex: () => 0,
    getRowsCount: () => rows.length,
    getColsCount: () => 3,
    getRange3: (row) => ({
      _foreachNoEmpty(visit) {
        for (const text of rows[row])
          if (visit({ getValueWithoutFormat: () => text })) return;
      },
    }),
  };
  const view = {
    _autoFitColumnsWidth: ([{ r1, r2 }]) => {
      fitted = [r1, r2];
    },
  };
  class Range {
    constructor(_c1, r1, _c2, r2) {
      Object.assign(this, { r1, r2 });
    }
  }
  createFitting({
    core: { wb: { getWorksheet: () => view } },
    frame: { Asc: { Range } },
    find: { sheet: () => sheet, box: () => ({ c1: 0, c2: 2 }) },
  }).fitColumns("Budget", "A:C");
  return fitted;
}

test("a title above a table and a remark below do not make its first column wide", () => {
  const title = ["Marketing budget for the whole year", "", ""];
  const table = [
    ["Item", "Cost", ""],
    ["Rent", "12", "x"],
  ];
  assert.deepEqual(fittedRows([title, ["", "", ""], ...table, title]), [2, 3]);
  assert.deepEqual(fittedRows([title, title]), [0, 1]);
});

test("what others wrote in a chart is not marked, neither before opening nor after", () => {
  const cleared = [];
  const text = (name) => ({
    Clear_CollaborativeMarks: () => cleared.push(name),
  });
  const list = {
    Clear_CollaborativeMarks: () => cleared.push("all from before"),
  };
  const chart = {
    cachedImage: "with marks",
    removeCachedCanvas: () => cleared.push("the picture of the chart"),
  };
  const shape = { cachedImage: "with marks" };
  dropMarks({
    core: {
      wbModel: {
        aWorksheets: [
          { Drawings: [{ graphicObject: chart }, { graphicObject: shape }] },
        ],
      },
    },
    frame: { AscCommon: { CollaborativeEditing: list } },
  });
  list.Add_ChangedClass(text("a new title"));
  assert.deepEqual(cleared, [
    "all from before",
    "the picture of the chart",
    "a new title",
  ]);
  assert.equal(chart.cachedImage, null);
  assert.equal(shape.cachedImage, null);
});

test("a font that is gone after an update loads the file again, once", () => {
  let tell;
  let stops = 0;
  const classes = new Set();
  const core = {
    asc_setViewMode() {},
    asc_registerCallback: (_, listen) => {
      tell = listen;
    },
  };
  noticeStop({
    core,
    frame: {
      Asc: { c_oAscError: { ID: { LoadingFontError: -26 } } },
      document: { body: { classList: classes } },
    },
    onStopped: () => {
      stops += 1;
    },
  });
  core.asc_setViewMode(false);
  tell(-3);
  assert.equal(stops, 0);
  tell(-26);
  core.asc_setViewMode(true);
  assert.equal(stops, 1);
  assert.ok(classes.has("hq-stopped"));
});

/** What a script of the editor would find around it. */
const within = (names) => Object.assign(globalThis, names);
afterEach(() => {
  for (const name of ["Grid", "oneOf", "sheetCalled", "fullAddressOf"])
    delete globalThis[name];
});

test("texts stay texts, days have to exist, and an apostrophe is only added when needed", () => {
  within({
    Grid: {
      dateFormat: () => "m/d/yyyy",
      staysText: (text) => !/^[=\d]/.test(text),
    },
  });
  const written = (value) => {
    const did = {};
    const cell = {
      GetNumberFormat: () => "General",
      SetValue: (text) => {
        did.text = text;
      },
      SetNumberFormat: (format) => {
        did.format = format;
      },
    };
    put({ GetRange: () => cell }, "A1", value);
    return did;
  };
  assert.deepEqual(written("Budget 2027"), { text: "Budget 2027" });
  assert.deepEqual(written("0041"), { text: "'0041" });
  assert.deepEqual(written("'=A1"), { text: "'=A1" });
  assert.deepEqual(written("12%"), { text: "12%" });
  assert.deepEqual(written("2025-03-31"), {
    text: "2025-03-31",
    format: "m/d/yyyy",
  });
  for (const none of ["2025-02-30", "2025-13-05"])
    assert.deepEqual(written(none), { text: `'${none}` });
});

test("twelve months above three costs go along the bottom", () => {
  const drawn = [];
  const chart = {
    SetLegendPos() {},
    GetAllSeries: () => [1, 2],
  };
  const [columns, rows] = [13, 4];
  const cells = {
    GetCol: () => 1,
    GetRow: () => 1,
    GetColumnsCount: () => columns,
    GetRowsCount: () => rows,
    GetWorksheet: () => ({ GetName: () => "Budget" }),
  };
  within({
    Grid: { calculate() {}, hasNumbers: () => true },
    oneOf: (known, word) => known[word],
    fullAddressOf: () => "'Budget'!$A$1:$M$4",
    sheetCalled: () => ({
      GetName: () => "Budget",
      GetRange: () => cells,
      AddChart: (_, inRows) => {
        drawn.push(inRows);
        return chart;
      },
    }),
  });
  const step = { sheet: "Budget", type: "column", data: "A1:M4", at: "A8" };
  CHART_STEPS.addChart.run(step);
  CHART_STEPS.addChart.run({ ...step, seriesInRows: false });
  assert.deepEqual(drawn, [true, false]);
});
