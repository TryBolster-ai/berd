import { createCopying } from "./copying.js";
import { createFilters } from "./filtering.js";
import { createFitting } from "./fitting.js";
import { createFormulas } from "./formulas.js";
import { createLooker } from "./looker.js";

/* What an agent does in a spreadsheet and the editor's published interface for macros
   cannot do, or does by halves. The scripts in commands/sheet/ find these under the name
   `Grid`. They give sheets and cells by name, as people do.

   Rows and columns are put in and taken out the way the buttons do it. The published way
   moves the cells, and leaves notes, charts, drop-down lists and the frozen rows where
   they were.

   What the editor refuses opens a dialog in front of the person, who never asked for it.
   For a script it is a mistake: it fails, and the agent is told. */

const ENGLISH = 1033;
const LONGEST_NAME = 31;
const MOST_AT_ONCE = 200_000;

export const isRows = (range) => /^\$?\d+:\$?\d+$/.test(range);
export const isColumns = (range) => /^\$?[A-Z]+:\$?[A-Z]+$/i.test(range);

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in */
export function createGrid({ core, frame }) {
  const { AscCommon: common, Asc: names } = frame;
  const { ID: MISTAKES } = names.c_oAscError;

  const find = {
    sheet(name) {
      const sheet = core.wbModel.getWorksheetByName(name);
      if (!sheet) throw new Error(`There is no sheet "${name}"`);
      return sheet;
    },
    box(sheet, range) {
      const box = sheet.getRange2(range)?.getBBox0();
      if (!box) throw new Error(`"${range}" does not name any cells`);
      return box;
    },
    /** The same, for something that goes from cell to cell. A whole column has a million,
        and nobody means all of them. */
    fewCells(sheet, range) {
      const box = find.box(sheet, range);
      const count = (box.r2 - box.r1 + 1) * (box.c2 - box.c1 + 1);
      if (count > MOST_AT_ONCE)
        throw new Error(
          `${range} has too many cells to fill at once. Name only the rows that are used`,
        );
      return box;
    },
  };
  const formulas = createFormulas({ core, frame, find });

  /** The person's. */
  let language = ENGLISH;
  /** What the editor wanted to tell the person last. */
  let refusal = null;
  const refused = () => {
    const [name = "it did not say why"] =
      Object.entries(MISTAKES).find(([, id]) => id === refusal) ?? [];
    // Such as "AutoFilterChangeError". Nobody has better words for all of them.
    return name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  };

  /** Agents write 1.5 and =SUM(A1,B1) whatever the person's language is. The editor
      reads those as the first of May and as a mistake for somebody in Germany. */
  const setNumbersOf = (id) => {
    common.setCurrentCultureInfo(id);
    common.parserHelp.setDigitSeparator(
      common.g_oDefaultCultureInfo.NumberDecimalSeparator,
    );
    common.oGeneralEditFormatCache.cleanCache();
    common.oNumFormatCache.cleanCache();
  };

  /** Does something on a sheet that only works on the one that is open. The person sees
      the one they were on. */
  const on = (sheet, work) => {
    const { wbModel: book, wb: view } = core;
    const before = book.getActiveWs();
    if (before === sheet) return work(view.getWorksheet());
    if (sheet.getHidden())
      throw new Error(`"${sheet.getName()}" is hidden. Show it first`);
    core.asc_showWorksheet(sheet.getIndex());
    try {
      return work(view.getWorksheet());
    } finally {
      core.asc_showWorksheet(before.getIndex());
    }
  };

  /** Rows such as "5:6" or columns such as "C:D". */
  const change = (what, name, range) => {
    const sheet = find.sheet(name);
    const box = find.box(sheet, range);
    if (!isRows(range) && !isColumns(range))
      throw new Error(`"${range}" is not rows like 5:6 or columns like C:D`);
    const { c_oAscInsertOptions: into, c_oAscDeleteOptions: out } = names;
    const [button, how] =
      what === "insert"
        ? ["insCell", isRows(range) ? into.InsertRows : into.InsertColumns]
        : ["delCell", isRows(range) ? out.DeleteRows : out.DeleteColumns];
    formulas.beforeMoving();
    refusal = null;
    let isDone = false;
    on(sheet, (view) => {
      const before = sheet.selectionRange.clone();
      sheet.selectionRange.clean();
      sheet.selectionRange.getLast().assign2(box);
      sheet.selectionRange.update();
      view.changeWorksheet(button, how, (ok) => {
        isDone = ok !== false;
      });
      before.Select(true);
    });
    if (!isDone)
      throw new Error(
        `The editor does not let ${range} in ${name} change: ${refused()}`,
      );
  };

  return {
    /** Runs a script. Numbers and formulas in it are English, and nothing opens. */
    within(work) {
      language = core.asc_getLocale() ?? ENGLISH;
      formulas.start();
      const { sendEvent } = core;
      core.sendEvent = function (event, ...about) {
        if (event !== "asc_onError")
          return sendEvent.call(this, event, ...about);
        [refusal] = about;
        if (refusal === MISTAKES.CircularReference) formulas.goesInCircles();
      };
      if (language !== ENGLISH) setNumbersOf(ENGLISH);
      try {
        return work();
      } finally {
        core.sendEvent = sendEvent;
        if (language !== ENGLISH) setNumbersOf(language);
      }
    },

    /** For scripts. */
    tools: {
      ...createLooker({ core, frame, find }),
      ...createFilters({ frame, find, on }),
      ...createCopying({ frame, find, formulas }),
      ...createFitting({ core, frame, find }),
      /** Whether a text stays one when somebody types it, and does not become a number, a
          day, a formula, yes or no, or an error. */
      staysText: (text) =>
        !/^(['=]|true$|false$|#)/i.test(text) &&
        !common.g_oFormatParser.isLocaleNumber(text) &&
        !common.g_oFormatParser.parse(text),
      /** How this person writes a date, as a format for cells. */
      dateFormat: () =>
        common.getShortDateFormat(common.g_aCultureInfos[language]),

      /** Throws when there are too many to go through one by one. */
      mustBeFew: (name, range) => void find.fewCells(find.sheet(name), range),
      /** As the Delete key does it. */
      empty: (name, range) => find.sheet(name).getRange2(range).cleanText(),
      setFormula: formulas.set,
      checkFormula: formulas.check,
      workOut: formulas.workOut,
      calculate: formulas.calculate,
      beforeMoving: formulas.beforeMoving,
      mistakes: formulas.mistakes,
      results: formulas.results,

      insert: (name, range) => change("insert", name, range),
      remove: (name, range) => change("remove", name, range),

      /** The rows above and the columns left of this stay in place. 0 and 0 lets go. */
      freeze: (name, rows, columns) =>
        on(find.sheet(name), () => core.asc_freezePane(null, columns, rows)),

      /** The new one is right after the old one. */
      copySheet(name, newName) {
        const { wbModel: book } = core;
        const before = book.getActiveWs();
        const at = find.sheet(name).getIndex();
        core.asc_copyWorksheet(at + 1, [newName], [at]);
        core.asc_showWorksheet(before.getIndex());
      },
      /** Lets formulas use a name for cells.
          @param cells such as "'Plan'!$B$2:$B$9" */
      nameCells(name, cells) {
        const { wbModel: book } = core;
        if (!book.checkDefName(name).status)
          throw new Error(`"${name}" cannot be a name, or is one already`);
        // The published way asks for a lock that nobody knows it has already. It gets it
        // after the script, and the name stayed when the script had failed.
        book.editDefinesNames(null, new names.asc_CDefName(name, cells));
        core.handlers.trigger("asc_onRefreshDefNameList");
      },
      /** What is wrong with a name for a new sheet, or null. */
      nameProblem(name) {
        // Large or small letters make no other name: Excel calls such a file damaged.
        const isTaken = core.wbModel.aWorksheets.some(
          (one) => one.getName().toLowerCase() === name.toLowerCase(),
        );
        if (isTaken) return `There is a sheet "${name}" already`;
        if (!core.asc_validSheetName(name) || name.length > LONGEST_NAME)
          return `"${name}" cannot be the name of a sheet: at most ${LONGEST_NAME} letters, and none of \\ / * ? : [ ]`;
        return null;
      },
    },
  };
}
