/* What undo in a spreadsheet needs while others have it open as well.

   Then the editor does not go back. For everything the person did last it works out a
   change that does the opposite, and sends that, see undo.js. It did so for cells and
   not for the rest: undo did nothing after a new rule for colours, a drop-down list, a
   name for cells or a filter, and put rows in a third order after they were sorted. All
   of these have an opposite now. One thing without one still keeps undo from doing
   anything: half of a step taken back would be worse.

   Taking out rows, columns or a sheet, and moving a sheet, also breaks the formulas that
   read them. The editor breaks them on every screen by itself, so undo knew nothing of
   it and left #REF! behind. Now those formulas are written down as they are, right
   before. For the others that changes nothing, and undo puts them back.

   Rules for colours move along with rows and columns, on every screen by itself. Only
   the person who pressed undo did not see them move, and the others were not told which
   rules came back. From then on the two had different rules. Now undo does its work in
   the same way as on every other screen, and tells what became of the rules. */

/** Many formulas can read the same rows. Beyond this, taking rows out would take long. */
const MOST_FORMULAS = 5_000;

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in */
export function mendTakingBack({ core, frame }) {
  const { AscCommonExcel: cells, AscCH: did, Asc: names } = frame;
  const { History } = frame.AscCommon;
  const { UndoRedoItemSerializable: Item } = cells;
  const swapped = (data) => data.CreateReverseChangeSpreadsheet();

  /** Only for a column that had no filter before. */
  const withoutFilter = ({ autoFiltersObject, activeCells, undo }) => {
    const { cellId, displayName } = autoFiltersObject ?? {};
    const { Ref, FilterColumns, AutoFilter } = undo ?? {};
    const heading = cellId && cells.g_oRangeCache.getAscRange(cellId);
    if (!Ref || !heading) return null;
    const before = AutoFilter?.FilterColumns ?? FilterColumns ?? [];
    if (before.some(({ ColId }) => ColId === heading.c1 - Ref.c1)) return null;
    const data = new cells.UndoRedoData_AutoFilter();
    return Object.assign(data, { cellId, displayName, activeCells });
  };

  const opposite = {
    worksheet: {
      // Copying cells leaves one of these, which does nothing.
      [did.historyitem_Worksheet_Null]: (data) => [
        did.historyitem_Worksheet_Null,
        swapped(data),
      ],
      [did.historyitem_Worksheet_CFRuleAdd]: (data) => [
        did.historyitem_Worksheet_CFRuleDelete,
        swapped(data),
      ],
      [did.historyitem_Worksheet_CFRuleDelete]: (data) => [
        did.historyitem_Worksheet_CFRuleAdd,
        swapped(data),
      ],
      [did.historyitem_Worksheet_DataValidationAdd]: (data) => [
        did.historyitem_Worksheet_DataValidationDelete,
        swapped(data),
      ],
      [did.historyitem_Worksheet_DataValidationDelete]: (data) => [
        did.historyitem_Worksheet_DataValidationAdd,
        swapped(data),
      ],
      [did.historyitem_Worksheet_DataValidationChange]: (data) => [
        did.historyitem_Worksheet_DataValidationChange,
        swapped(data),
      ],
      [did.historyitem_Worksheet_Sort]: (data) => {
        const { bbox, places, sortByRow } = data;
        const list = places.map(
          ({ bRow, from, to }) =>
            new cells.UndoRedoData_FromToRowCol(bRow, to, from),
        );
        return [
          did.historyitem_Worksheet_Sort,
          new cells.UndoRedoData_SortData(bbox, list, sortByRow),
        ];
      },
    },
    workbook: {
      [did.historyitem_Workbook_DefinedNamesChange]: (data) => [
        did.historyitem_Workbook_DefinedNamesChange,
        swapped(data),
      ],
    },
    filters: {
      [did.historyitem_AutoFilter_Apply]: (data) => {
        const clean = withoutFilter(data);
        return clean && [did.historyitem_AutoFilter_ClearFilterColumn, clean];
      },
    },
  };
  const oppositeFor = ({ oClass, nActionType }) => {
    if (oClass === cells.g_oUndoRedoWorksheet)
      return opposite.worksheet[nActionType];
    if (oClass === cells.g_oUndoRedoWorkbook)
      return opposite.workbook[nActionType];
    if (oClass === cells.g_oUndoRedoAutoFilters)
      return opposite.filters[nActionType];
    // One property of such a rule.
    if (oClass === cells.g_oUndoRedoCF)
      return (data) => [nActionType, swapped(data)];
  };

  const { CreateReverseChange } = Item.prototype;
  Item.prototype.CreateReverseChange = function () {
    const make = this.oData && oppositeFor(this);
    if (!make) return CreateReverseChange.call(this);
    const [type, data] = make(this.oData) ?? [];
    if (!data) return undefined;
    // For everyone, also when the change came along with rows and nobody was told.
    const isForMe = false;
    return new Item(
      this.oClass,
      type,
      this.nSheetId,
      this.oRange,
      data,
      isForMe,
    );
  };

  const { CoHistory: together } = frame.AscCommon.CollaborativeEditing;
  const { UndoOwnPoint } = together;
  together.UndoOwnPoint = function () {
    const book = core.wbModel;
    const before = book.bCollaborativeChanges;
    // What the editor sets while it takes in the changes of others.
    book.bCollaborativeChanges = true;
    try {
      return UndoOwnPoint.call(this);
    } finally {
      book.bCollaborativeChanges = before;
    }
  };

  /** Writes down formulas and names, as if somebody had typed the same once more.
      @param isLost whether what one reads, a sheet and cells, goes or moves
      @param gone a sheet that takes its own formulas along */
  const keep = (isLost, gone = null) => {
    const { wbModel: book } = core;
    const found = [];
    const reads = (parsed) =>
      parsed?.outStack?.some((part) => {
        const box = part.getBBox0?.();
        const sheet = box && (part.getWS?.() ?? part.wsFrom);
        return sheet && isLost(sheet, box);
      });
    for (const sheet of book.aWorksheets) {
      if (sheet === gone) continue;
      sheet
        .getRange3(0, 0, sheet.getRowsCount(), sheet.getColsCount())
        ._foreachNoEmpty((cell) => {
          if (!cell.isFormula()) return;
          const { nRow: row, nCol: col } = cell;
          cell.processFormula((parsed) => {
            if (reads(parsed)) found.push({ sheet, row, col });
          });
        });
    }
    if (found.length > MOST_FORMULAS) return;
    for (const { sheet, row, col } of found)
      sheet._getCell(row, col, (cell) => {
        const now = cell.getValueData();
        History.Add(
          cells.g_oUndoRedoCell,
          did.historyitem_Cell_ChangeValue,
          sheet.getId(),
          new names.Range(col, row, col, row),
          new cells.UndoRedoData_CellSimpleData(row, col, now, now),
        );
      });
    book.dependencyFormulas._foreachDefName((name) => {
      // Tables have names of their own.
      if (name.type) return;
      if (!reads(name.parsedRef)) return;
      const now = name.getUndoDefName();
      History.Add(
        cells.g_oUndoRedoWorkbook,
        did.historyitem_Workbook_DefinedNamesChange,
        null,
        null,
        new cells.UndoRedoData_FromTo(now, now),
      );
    });
  };

  const before = (owner, name, look) => {
    const act = owner[name];
    owner[name] = function (...args) {
      const book = core.wbModel;
      const isOwn =
        !book.bUndoChanges && !book.bRedoChanges && History.CanAddChanges();
      if (!isOwn) return act.apply(this, args);
      History.Create_NewPoint();
      History.StartTransaction();
      try {
        look.apply(this, args);
        return act.apply(this, args);
      } finally {
        History.EndTransaction();
      }
    };
  };
  const lines = (isIn) =>
    function (from, to) {
      keep((sheet, box) => sheet === this && isIn(box, from, to));
    };
  const { Worksheet, Workbook } = cells;
  before(
    Worksheet.prototype,
    "removeRows",
    lines(({ r1, r2 }, from, to) => r1 <= to && r2 >= from),
  );
  before(
    Worksheet.prototype,
    "removeCols",
    lines(({ c1, c2 }, from, to) => c1 <= to && c2 >= from),
  );
  const wholeSheet = function (index) {
    const gone = this.aWorksheets[index];
    keep((sheet) => sheet === gone, gone);
  };
  before(Workbook.prototype, "removeWorksheet", wholeSheet);
  before(Workbook.prototype, "replaceWorksheet", wholeSheet);
}
