import { wholeSheet } from "./address.js";

/* The sheets of a file, and names for cells, see sheet.js. */

export const SHEET_STEPS = {
  addSheet: {
    cells: () => [{ newSheet: true }],
    adds: ({ name }) => name,
    run: ({ name }) => {
      const problem = Grid.nameProblem(name);
      if (problem) throw new Error(problem);
      Api.AddSheet(name);
      const all = Api.GetSheets();
      const last = all[all.length - 1];
      if (last.GetName() !== name) Api.GetSheet(name).Move(null, last);
      return `Added the sheet ${name}.`;
    },
  },
  copySheet: {
    cells: (step) => [{ newSheet: true }, ...wholeSheet(step)],
    adds: ({ name }) => name,
    run: ({ sheet, name }) => {
      const problem = Grid.nameProblem(name);
      if (problem) throw new Error(problem);
      const from = sheetCalled(sheet).GetName();
      Grid.copySheet(from, name);
      return `Copied the sheet ${from} as ${name}.`;
    },
  },
  changeSheet: {
    cells: wholeSheet,
    adds: ({ name }) => name,
    run: ({ sheet, name, before, hidden }) => {
      const where = sheetCalled(sheet);
      const was = where.GetName();
      const done = [];
      if (name && name !== was) {
        const problem = Grid.nameProblem(name);
        // Only other letters, such as "budget" for "Budget".
        if (problem && name.toLowerCase() !== was.toLowerCase())
          throw new Error(problem);
        where.SetName(name);
        done.push(`is called ${name}`);
      }
      if (before) {
        const last = Api.GetSheets().slice(-1)[0];
        if (before === "end") where.Move(null, last);
        else where.Move(sheetCalled(before));
        done.push(before === "end" ? "is the last one" : `is before ${before}`);
      }
      if (hidden !== undefined) {
        const others = Api.GetSheets().filter(
          (s) => s.GetVisible() && s.GetName() !== where.GetName(),
        );
        if (hidden && others.length === 0)
          throw new Error("One sheet has to stay visible");
        where.SetVisible(!hidden);
        done.push(hidden ? "is hidden" : "shows");
      }
      return `The sheet ${was} ${done.join(" and ")} now.`;
    },
  },
  deleteSheet: {
    cells: wholeSheet,
    run: ({ sheet }) => {
      const where = sheetCalled(sheet);
      const name = where.GetName();
      if (Api.GetSheets().length === 1)
        throw new Error("The only sheet of a file cannot be deleted");
      Grid.beforeMoving();
      where.Delete();
      return `Deleted the sheet ${name}.`;
    },
  },
  nameCells: {
    // A name points to rows and columns, and nobody may move those at the same moment.
    cells: (step) => [{ newName: true }, ...wholeSheet(step)],
    run: ({ sheet, range, name }) => {
      if (!/^[\p{L}_\\][\p{L}\d_.\\]*$/u.test(name))
        throw new Error(`"${name}" is not a name for cells, like tax_rate`);
      Grid.nameCells(name, fullAddressOf(sheet, range));
      return `${range} in ${sheetCalled(sheet).GetName()} is called ${name} now.`;
    },
  },
};
