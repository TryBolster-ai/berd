import { cellsOf, wholeSheet } from "./address.js";

/* How cells look and how large they are, see sheet.js. */

/** Every side the editor knows by itself. */
export function drawBorder(cells, which, color) {
  const sides = {
    all: [
      "Top",
      "Bottom",
      "Left",
      "Right",
      "InsideHorizontal",
      "InsideVertical",
    ],
    outside: ["Top", "Bottom", "Left", "Right"],
    top: ["Top"],
    bottom: ["Bottom"],
    left: ["Left"],
    right: ["Right"],
  };
  const isNone = which === "none";
  const line = colorOf(color ?? "#000000");
  for (const side of oneOf({ ...sides, none: sides.all }, which, "border"))
    cells.SetBorders(side, isNone ? "None" : "Thin", line);
}

export const LOOK_STEPS = {
  formatCells: {
    cells: ({ sheet, range }) => cellsOf(sheet, [range]),
    run: ({
      sheet,
      range,
      format,
      bold,
      italic,
      underline,
      strike,
      size,
      font,
      color,
      fill,
      align,
      valign,
      wrap,
      border,
      borderColor,
      merge,
    }) => {
      const where = sheetCalled(sheet);
      const cells = where.GetRange(range);
      if (merge === true) cells.Merge(false);
      if (merge === false) cells.UnMerge();
      if (format !== undefined) cells.SetNumberFormat(format);
      if (bold !== undefined) cells.SetBold(bold);
      if (italic !== undefined) cells.SetItalic(italic);
      if (underline !== undefined)
        cells.SetUnderline(underline ? "single" : "none");
      if (strike !== undefined) cells.SetStrikeout(strike);
      if (size) cells.SetFontSize(size);
      if (font) cells.SetFontName(font);
      if (color) cells.SetFontColor(colorOf(color));
      if (fill) cells.SetFillColor(fill === "none" ? "No Fill" : colorOf(fill));
      if (align)
        cells.SetAlignHorizontal(
          oneOf(
            { left: "left", center: "center", right: "right" },
            align,
            "align",
          ),
        );
      if (valign)
        cells.SetAlignVertical(
          oneOf(
            { top: "top", middle: "center", bottom: "bottom" },
            valign,
            "valign",
          ),
        );
      if (wrap !== undefined) cells.SetWrap(wrap);
      if (border) drawBorder(cells, border, borderColor);
      return `Changed how ${range} in ${where.GetName()} looks.`;
    },
  },
  setSize: {
    cells: wholeSheet,
    run: ({ sheet, range, size, hidden }) => {
      const where = sheetCalled(sheet);
      const cells = where.GetRange(range);
      const isRows = /^\$?\d+:\$?\d+$/.test(range);
      if (!isRows && !/^\$?[A-Z]+:\$?[A-Z]+$/i.test(range))
        throw new Error(`"${range}" is not rows like 5:6 or columns like C:D`);
      if (hidden !== undefined) cells.SetHidden(hidden);
      if (size === "fit") {
        // It is measured by what cells show.
        Grid.calculate();
        if (isRows) cells.AutoFit(true, false);
        else Grid.fitColumns(where.GetName(), range);
      } else if (typeof size === "number") {
        if (isRows) cells.SetRowHeight(size);
        else cells.SetColumnWidth(size);
      } else if (size !== undefined)
        throw new Error(`"size" is a number or "fit", not "${size}"`);
      const what = `${isRows ? "rows" : "columns"} ${range} in ${where.GetName()}`;
      return hidden ? `Hid ${what}.` : `Changed the size of ${what}.`;
    },
  },
  freeze: {
    cells: wholeSheet,
    run: ({ sheet, rows = 0, columns = 0 }) => {
      const where = sheetCalled(sheet);
      Grid.freeze(where.GetName(), rows, columns);
      const what = [
        rows && `${rows} row${rows === 1 ? "" : "s"}`,
        columns && `${columns} column${columns === 1 ? "" : "s"}`,
      ].filter(Boolean);
      return what.length
        ? `The first ${what.join(" and ")} of ${where.GetName()} stay in place now.`
        : `Nothing in ${where.GetName()} stays in place any more.`;
    },
  },
};
