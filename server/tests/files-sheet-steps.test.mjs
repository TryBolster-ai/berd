import assert from "node:assert/strict";
import test from "node:test";
import { checkOperations, guideFor } from "../files/agent/operations.mjs";

const check = (...steps) => checkOperations("sheet", steps);
const sheet = "Budget";

test("steps for a spreadsheet take rows of plain values, with formulas as text", () => {
  const steps = [
    {
      do: "setRows",
      sheet,
      at: "A1",
      rows: [
        ["Month", "Revenue"],
        ["2025-01-31", 1200.5],
        ["Total", "=SUM(B2:B2)"],
        [null, true],
      ],
    },
    { do: "setCells", sheet, cells: { B2: 120, "D2:D13": "=B2-C2" } },
    { do: "sort", sheet, range: "A1:D9", by: [{ column: "B", down: true }] },
    { do: "insert", sheet, range: "5:6" },
  ];
  assert.deepEqual(check(...steps), steps);
});

test("the model says which sheet it means, every time", () => {
  assert.throws(
    () => check({ do: "setCells", cells: { B2: 1 } }),
    /needs "sheet"/,
  );
});

test("places and values that would come out wrong go back to the model", () => {
  for (const [step, wrong] of [
    [{ do: "setRows", sheet, at: "A1:B2", rows: [[1]] }, /one cell/],
    [{ do: "setRows", sheet, at: "A1", rows: [1, 2] }, /list of rows/],
    [{ do: "setRows", sheet, at: "A1", rows: [[{ v: 1 }]] }, /list of rows/],
    [{ do: "setCells", sheet, cells: { "Budget!B2": 1 } }, /without the sheet/],
    [{ do: "setCells", sheet, cells: { B2: [1] } }, /one value/],
    [{ do: "formatCells", sheet, range: "the total", bold: true }, /B2:D9/],
    [{ do: "remove", sheet, range: "A1:B2" }, /rows like/],
  ])
    assert.throws(() => check(step), wrong, JSON.stringify(step));
});

test("what the editor or Excel would not take goes back to the model as well", () => {
  const long = "x".repeat(32_768);
  const many = Array.from({ length: 80 }, (_, i) => `Choice ${i}`);
  for (const [step, wrong] of [
    [{ do: "setCells", sheet, cells: { A0: 1 } }, /not a cell/],
    [{ do: "setCells", sheet, cells: { A1048577: 1 } }, /not a cell/],
    [{ do: "setCells", sheet, cells: { A1: long } }, /at most 32767/],
    [{ do: "setRows", sheet, at: "A1", rows: [[long]] }, /at most 32767/],
    [{ do: "formatCells", sheet, range: "A1", fill: "red" }, /colour/],
    [{ do: "formatCells", sheet, range: "A1", size: 0 }, /from 1 to 409/],
    [{ do: "setCells", sheet, cells: { A1: "=LET(x,B2,x*2)" } }, /no .* LET/],
    [{ do: "setRows", sheet, at: "A1", rows: [["=query(A:B)"]] }, /QUERY/],
    [{ do: "setRows", sheet, at: "A1", rows: [["$1,200.50"]] }, /only the num/],
    [{ do: "setCells", sheet, cells: { A1: "12,000" } }, /only the number/],
    [{ do: "formatCells", sheet, range: "A1", align: "justify" }, /left/],
    [{ do: "setSize", sheet, range: "A:A", size: 999 }, /from 0 to 255/],
    [{ do: "setSize", sheet, range: "A:A", size: "wide" }, /"fit"/],
    [{ do: "freeze", sheet, rows: -1 }, /whole number/],
    [{ do: "freeze", sheet, columns: 1.5 }, /whole number/],
    [{ do: "insert", sheet, range: "1:1048576" }, /too many rows/],
    [
      { do: "addChart", sheet, type: "donut", data: "A1:B4", at: "D2" },
      /doughnut/,
    ],
    [{ do: "highlight", sheet, range: "A1", when: "bigger" }, /between/],
    [
      { do: "allowOnly", sheet, range: "A1", kind: "list", list: many },
      /in cells/,
    ],
    [{ do: "note", sheet, cell: "B2:C3", text: "why" }, /one cell/],
  ])
    assert.throws(() => check(step), wrong, JSON.stringify(step).slice(0, 80));
});

test("what is right in Excel's eyes gets through", () => {
  const steps = [
    { do: "formatCells", sheet, range: "$A$1", align: "Center", fill: "none" },
    { do: "setSize", sheet, range: "5:6", size: 300 },
    { do: "remove", sheet, range: "1:1048576" },
    { do: "addChart", sheet, type: "Line", data: "A1:B4", at: "d2" },
    { do: "highlight", sheet, range: "A1:B4", when: "<", value: "2025-03-31" },
  ];
  assert.deepEqual(check(...steps), steps);
});

test("words in a number format need quotes, or they are taken for parts of a day", () => {
  const isRight = (format) => {
    try {
      check({ do: "formatCells", sheet, range: "A1", format });
      return true;
    } catch {
      return false;
    }
  };
  for (const format of [
    "0.00",
    "0%",
    "@",
    "General",
    "yyyy-mm-dd",
    "d mmm yyyy h:mm AM/PM",
    "[h]:mm:ss.00",
    '#,##0 "SF"',
    '"$"#,##0.00_);[Red]("$"#,##0.00)',
    "[$€-407] #,##0.00",
    "0.00E+00",
    "# ?/?",
    "€ 0",
  ])
    assert.ok(isRight(format), format);
  for (const format of ["0 SF", "#,##0 sqft", "0 m²", "0.0x", '0"', "[[["])
    assert.ok(!isRight(format), format);
});

test("texts that only look like a formula or an amount get through", () => {
  const steps = [
    { do: "setCells", sheet, cells: { A1: '="let(it be"&B1', A2: "LET(x)" } },
    { do: "setCells", sheet, cells: { A1: "'$5", A2: "$5 a day", A3: "1,2" } },
  ];
  assert.deepEqual(check(...steps), steps);
});

test("the model hears of each step", () => {
  const guide = guideFor("sheet");
  for (const name of ["setRows", "sort", "highlight", "addChart", "makeTable"])
    assert.match(guide, new RegExp(name));
});
