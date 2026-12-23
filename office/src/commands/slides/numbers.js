import { heightOf, rowsOf, setColumns } from "./inside.js";
import { fillWith, lookOf, strokeOf } from "./look.js";
import { deck } from "./names.js";
import { runsOf, writeText } from "./texts.js";

/* Tables and charts that look finished as they are: large enough letters, no more lines
   than needed, and the deck's own colours. */

/** @param area how much room it has */
export function fillTable(table, rows, area) {
  const SIZES = [18, 16, 14, 12, 10, 9];
  /** Rows are measured in whole parts, which adds up. */
  const SLACK = 1.01;
  const isNumber = (text) => /^[\s\d.,%+\-–$€£()]+[kmb%]?$/i.test(text.trim());
  const isOfNumbers = (c) => {
    const column = rows.slice(1).map((row) => String(row[c] ?? ""));
    return column.some(Boolean) && column.every((t) => !t || isNumber(t));
  };
  eachTableCell(table, (cell, r, c) => {
    writeText(cell.GetContent(), String(rows[r][c] ?? ""));
    cell.SetVerticalAlign("center");
    if (isOfNumbers(c)) cell.GetContent().GetElement(0).SetJc("right");
  });
  setColumns(table, columnsFor(rows));
  // The largest letters with which all of it fits.
  const fits = (size) => {
    sizeTable(table, size, area.height);
    return heightOf(table) <= area.height * SLACK;
  };
  if (!SIZES.some(fits))
    deck().full.push({ thing: table, why: "is longer than there is room for" });
}

/** How wide the columns are to each other: as their longest text, so that "No" does not
    get as much room as a sentence. A very long one takes a second line instead of all
    the room, and none gets too narrow to read.
    @returns one number for each column */
export function columnsFor(rows) {
  const [LEAST, MOST] = [8, 32];
  const count = Math.max(...rows.map((row) => row.length));
  return Array.from({ length: count }, (_, c) => {
    const longest = Math.max(...rows.map((row) => String(row[c] ?? "").length));
    return Math.min(Math.max(longest, LEAST), MOST);
  });
}

/** Rows as high as their text, with some air, and not stretched over the slide. */
export function sizeTable(table, size, height) {
  const POINT = 12_700;
  /** Beside the words, in the twentieths of a point that cells are measured in. */
  const AIR = 10;
  const rows = rowsOf(table);
  for (const row of rows)
    row.SetHeight(Math.min(height / rows.length, size * 2.2 * POINT));
  eachTableCell(table, (cell) => {
    runsOf(cell.GetContent().GetElement(0)).forEach(lookOf({ size }));
    cell.SetCellMarginLeft(size * AIR);
    cell.SetCellMarginRight(size * AIR);
  });
}

/** @param work gets the cell and the numbers of its row and column, from 0 */
export function eachTableCell(table, work) {
  rowsOf(table).forEach((row, r) => {
    for (let c = 0; c < row.GetCellsCount(); c++) work(row.GetCell(c), r, c);
  });
}

/** @returns the chart, as large as `box` */
export function fillChart({ kind, categories, series, title }, box) {
  const KINDS = {
    column: "bar",
    bar: "horizontalBar",
    line: "lineNormal",
    area: "areaNormal",
    pie: "pie",
    doughnut: "doughnut",
    "stacked column": "barStacked",
    "stacked bar": "horizontalBarStacked",
  };
  if (!KINDS[kind])
    throw new Error(
      `There is no chart "${kind}". Use ${Object.keys(KINDS).join(", ")}`,
    );
  const values = series.map((one) => (one.values ?? []).map(Number));
  if (values.length === 0 || values.flat().some((n) => !Number.isFinite(n)))
    throw new Error(
      'A chart needs numbers, as in [{"name": "Sales", "values": [4, 7]}]',
    );
  if (values.some((list) => list.length !== categories.length))
    throw new Error("Every series needs one number for each category");
  const chart = Api.CreateChart(
    KINDS[kind],
    values,
    series.map((one) => String(one.name ?? "")),
    categories.map(String),
    box.width,
    box.height,
    2,
    values.map(() => "General"),
  );
  dressChart(chart, {
    kind,
    title,
    names: series.map(({ name }) => String(name ?? "")),
  });
  return chart;
}

export function dressChart(chart, { kind, title, names }) {
  const count = names.length;
  const isRound = kind === "pie" || kind === "doughnut";
  // PowerPoint and Google write the name of a single series above the chart by
  // themselves, and the editor does not. Said outright it is the same everywhere.
  const heading = title || (names.length === 1 ? names[0] : "");
  if (heading) chart.SetTitle(heading, 16, false);
  // It lies on the slide and not in a box.
  chart.SetOutLine(strokeOf("none"));
  chart.Fill(fillWith("none"));
  chart.SetLegendPos(isRound ? "right" : count > 1 ? "bottom" : "none");
  if (isRound || count > 1) chart.SetLegendFontSize(14);
  if (isRound) return chart.SetShowDataLabels(false, false, false, true);
  chart.SetHorAxisLabelsFontSize(14);
  chart.SetVertAxisLabelsFontSize(14);
  const isAcross = kind === "bar" || kind === "stacked bar";
  const lines = isAcross
    ? "SetMajorVerticalGridlines"
    : "SetMajorHorizontalGridlines";
  chart[lines](strokeOf("background2", 1));
  if (kind === "line")
    for (let i = 0; i < count; i++)
      chart.SetSeriesOutLine(strokeOf(`accent${(i % 6) + 1}`, 2.5), i, false);
  else if (count === 1) chart.SetSeriesFill(fillWith("accent1"), 0, false);
}
