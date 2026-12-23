/* What an agent can do in a spreadsheet, see document.js. `cells` names what a step will
   write to, so the editor can keep others out of there for that moment. */

export const STEPS = {
  setCells: {
    cells: ({ sheet, cells }) =>
      Object.keys(cells).map((range) => ({ sheet, range })),
    run: ({ sheet, cells }) => {
      const where = sheet ? Api.GetSheet(sheet) : Api.GetActiveSheet();
      if (!where) throw new Error(`There is no sheet "${sheet}"`);
      const names = Object.keys(cells);
      for (const name of names)
        where.GetRange(name).SetValue(String(cells[name] ?? ""));
      return `Filled in ${names.length === 1 ? names[0] : `${names.length} cells`} in ${where.GetName()}.`;
    },
  },
  formatCells: {
    cells: ({ sheet, range }) => [{ sheet, range }],
    run: ({ sheet, range, bold, fill, format }) => {
      const where = sheet ? Api.GetSheet(sheet) : Api.GetActiveSheet();
      if (!where) throw new Error(`There is no sheet "${sheet}"`);
      const cells = where.GetRange(range);
      if (bold !== undefined) cells.SetBold(bold);
      if (format) cells.SetNumberFormat(format);
      if (fill) {
        const [r, g, b] = /^#(..)(..)(..)$/.exec(fill)?.slice(1) ?? [];
        if (!b) throw new Error(`"${fill}" is not a colour like #fff3e2`);
        cells.SetFillColor(
          Api.CreateColorFromRGB(
            parseInt(r, 16),
            parseInt(g, 16),
            parseInt(b, 16),
          ),
        );
      }
      return `Changed how ${range} in ${where.GetName()} looks.`;
    },
  },
  addSheet: {
    cells: () => [{ newSheet: true }],
    run: ({ name }) => {
      if (
        Api.GetSheets().some(
          (s) => s.GetName().toLowerCase() === name.toLowerCase(),
        )
      )
        throw new Error(`There is a sheet "${name}" already`);
      Api.AddSheet(name);
      return `Added the sheet ${name}.`;
    },
  },
};

/** Every sheet, with the address of each cell and the formula behind a number. */
export function read() {
  const LONGEST = 5_000;
  const said = [];
  for (const sheet of Api.GetSheets()) {
    said.push(`## ${sheet.GetName()}`);
    let count = 0;
    sheet.GetUsedRange()?.ForEach((cell) => {
      const value = cell.GetText();
      if (value === "" || value == null || ++count > LONGEST) return;
      const formula = String(cell.GetFormula() ?? "");
      const address = cell
        .GetAddress(false, false, "xlA1", false)
        .replace(/^.*!/, "");
      said.push(
        `${address}: ${value}${formula.startsWith("=") ? ` (${formula})` : ""}`,
      );
    });
    if (count > LONGEST) said.push(`… and ${count - LONGEST} more cells`);
  }
  return said.join("\n");
}
