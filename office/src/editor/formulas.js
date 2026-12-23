/* Formulas that a script writes, see grid.js.

   They are worked out at the end of the script, before anybody sees it. One that comes to
   #NAME? or #REF! is a mistake: then nothing of the script counts, and the agent hears
   which cell it was. Other errors can be right, as when a number is still missing, so the
   agent is only told about those. The same goes for formulas from before that lost the
   cells they were about. */

const ERROR = /^#[A-Z/0!]+[!?A]$/;
const NEVER_RIGHT = new Set(["#NAME?", "#REF!"]);
/** For an agent that filled a whole column, a few say enough. */
const MOST_RESULTS = 12;
const MOST_ERRORS = 8;

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in
    @param find `sheet`, `box` and `fewCells` for names, see grid.js */
export function createFormulas({ core, frame, find }) {
  const { AscCommon: common, AscCommonExcel: cells, Asc: names } = frame;
  const { ID: MISTAKES } = names.c_oAscError;
  const { g_cCalcRecursion: circles } = cells;

  /** Where the script wrote some. */
  let written = [];
  /** Those that came to something, once all of them were looked at. */
  let fine = [];
  /** Whether one of them reads its own cell. The editor shows 0 in that case. */
  let isCircle = false;
  /** How many cells pointed to nothing before the script took cells away, or null. */
  let lostBefore = null;

  const parse = (formula, sheet, address) => {
    const parsed = new cells.parserFormula(formula.slice(1), null, sheet);
    const result = new cells.ParseResult();
    if (parsed.parse(false, false, result)) return parsed;
    const why = {
      [MISTAKES.FrmlWrongFunctionName]: "it uses a function that is not there",
      [MISTAKES.FrmlWrongReferences]: "it points to cells that are not there",
      [MISTAKES.FrmlWrongCountArgument]:
        "a function got too many or too few values",
      [MISTAKES.FrmlWrongMaxArgument]: "a function got too many values",
    }[result.error];
    throw new Error(
      `The formula ${formula} for ${address} cannot be read${why ? `: ${why}` : ""}`,
    );
  };

  /** The editor puts this off until a script has ended. */
  const calculate = () => {
    const all = core.wbModel.dependencyFormulas;
    const held = all.lockCounter;
    all.lockCounter = 0;
    try {
      all.calcTree();
    } finally {
      all.lockCounter = held;
    }
  };

  const everyCell = (sheet, { r1, c1, r2, c2 }, visit) =>
    // A value would end the walk, see _foreachNoEmpty.
    sheet.getRange3(r1, c1, r2, c2)._foreachNoEmpty((cell) => {
      visit(cell);
    });

  /** The formulas in the whole file that point to cells that are gone. */
  const lost = () => {
    const found = [];
    for (const sheet of core.wbModel.aWorksheets)
      everyCell(
        sheet,
        { r1: 0, c1: 0, r2: sheet.getRowsCount(), c2: sheet.getColsCount() },
        (cell) => {
          if (cell.isFormula() && cell.getValue() === "#REF!")
            found.push(`${cell.getName()} in ${sheet.getName()}`);
        },
      );
    return found;
  };

  const some = (list, most, say) => [
    ...list.slice(0, most).map(say),
    ...(list.length > most ? ["and more"] : []),
  ];

  /** Looks at what was written so far. */
  const check = () => {
    const [errors, fine] = [[], []];
    if (written.length > 0) calculate();
    if (isCircle)
      throw new Error(
        "One of these formulas reads its own cell, directly or through other formulas",
      );
    for (const { sheet, box } of written)
      everyCell(sheet, box, (cell) => {
        const shows = cell.getValue();
        const at = cell.getName();
        const formula = `=${cell.getFormula()}`;
        if (NEVER_RIGHT.has(shows))
          throw new Error(
            `${at} in ${sheet.getName()} would show ${shows}, with the formula ${formula}`,
          );
        const list = ERROR.test(shows) ? errors : fine;
        if (list.length <= MOST_RESULTS) list.push({ at, shows, formula });
      });
    written = [];
    return { errors, fine };
  };

  return {
    calculate,
    /** Before a script. */
    start() {
      written = [];
      fine = [];
      isCircle = false;
      lostBefore = null;
      // It only says so once, until there are none left in the file.
      circles.setShowCycleWarn(true);
    },
    /** The editor noticed it while it worked them out. One that a person made before, and
        that this script only comes across, is theirs. */
    goesInCircles() {
      isCircle ||= circles
        .getCycleCells()
        .some(({ ws, nRow, nCol }) =>
          written.some(
            ({ sheet, box }) => sheet === ws && box.contains(nCol, nRow),
          ),
        );
    },
    /** Before rows, columns or a sheet go or move: after that, the places of what was
        written are not the same any more. */
    beforeMoving() {
      check();
      calculate();
      lostBefore ??= lost().length;
    },

    /** At the end of a script: which of its formulas show an error, and which ones from
        before lost cells they need. */
    mistakes() {
      const { errors, fine: others } = check();
      fine = others;
      const said = some(
        errors,
        MOST_ERRORS,
        ({ at, shows, formula }) => `${at} shows ${shows}, with ${formula}`,
      );
      if (lostBefore === null) return said;
      calculate();
      const now = lost();
      if (now.length > lostBefore)
        said.push(
          `These formulas lost cells they need and show #REF!: ${some(now, MOST_ERRORS, (at) => at).join(", ")}.`,
        );
      return said;
    },
    /** After that, what the others come to. */
    results: () =>
      fine.length > 0
        ? [
            `Now ${some(fine, MOST_RESULTS, ({ at, shows }) => (shows === "" ? `${at} is empty` : `${at} = ${shows}`)).join(", ")}.`,
          ]
        : [],

    /** Throws when it cannot be read.
        @param about what to call its place in the mistake */
    check: (name, formula, about) =>
      void parse(formula, find.sheet(name), about),

    /** Puts a formula into every cell of a range, written for the first one. In the
        others it points as far away as there, as when somebody drags it down. */
    set(name, range, formula) {
      const sheet = find.sheet(name);
      const box = find.fewCells(sheet, range);
      const parsed = parse(formula, sheet, range);
      written.push({ sheet, box });
      for (let row = box.r1; row <= box.r2; row++)
        for (let col = box.c1; col <= box.c2; col++) {
          const cell = sheet.getRange3(row, col, row, col);
          // In a cell for text it would stay the text it is.
          if (cell.getNumFormatStr() === "@") cell.setNumFormat("General");
          if (row === box.r1 && col === box.c1) {
            cell.setValue(formula);
            continue;
          }
          parsed.isParsed = false;
          parsed.outStack = [];
          parsed.parse(false, false);
          const away = new common.CellBase(row - box.r1, col - box.c1);
          cell.setValue(`=${parsed.changeOffset(away, null, true).assemble()}`);
        }
    },

    /** The formula as it is that far away, as when somebody copies its cell. */
    moved: (sheet, formula, rows, columns) =>
      `=${parse(formula, sheet, "a copy")
        .changeOffset(new common.CellBase(rows, columns), null, true)
        .assemble()}`,

    /** What a cell with this formula would show, without writing it anywhere. */
    workOut(name, formula) {
      const parsed = parse(formula, find.sheet(name), "this question");
      const result = parsed.calculate(null, new names.Range(0, 0, 0, 0));
      const { cElementType: is } = cells;
      const isMany =
        result.type === is.cellsRange ||
        result.type === is.cellsRange3D ||
        result.type === is.array;
      if (!isMany) return String(result.getValue());
      const rows = result.getMatrix();
      return (Array.isArray(rows[0]?.[0]) ? rows[0] : rows)
        .slice(0, 100)
        .map((row) => row.map((one) => String(one.getValue())).join(" | "))
        .join("\n");
    },
  };
}
