/* Asks for cells the way the grid does when somebody types in one. Scripts and undo do
   not, and then two people see different numbers in the same cell. */

/** How long to wait for somebody else, who is often done with a cell a moment later. */
const PATIENCE_MS = 6_000;
/** For one answer. */
const ANSWER_MS = 5_000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in */
export function createCells({ core, frame }) {
  const { collaborativeEditing: locks, wbModel: book } = core;
  const cells = frame.AscCommonExcel;
  const types =
    frame.AscCommon.c_oAscLockTypeElem ??
    cells.c_oAscLockTypeElem ??
    frame.Asc.c_oAscLockTypeElem;

  // What the editor calls the places that can be asked for.
  const newSheet = () =>
    locks.getLockInfo(
      types.Sheet,
      null,
      cells.c_oAscLockAddSheet,
      cells.c_oAscLockAddSheet,
    );
  const box = (sheetId, { c1, r1, c2, r2 }) =>
    locks.getLockInfo(
      types.Range,
      null,
      sheetId,
      new cells.asc_CCollaborativeRange(c1, r1, c2, r2),
    );
  /** For what is about more than cells, such as rows that move and charts. */
  const wholeSheet = (id) => locks.getLockInfo(types.Sheet, null, id, id);
  /** For a new name that formulas can use. The grid asks for the same. */
  const newName = () => locks.getLockInfo(types.Object, null, -1, null);
  /** Large or small letters make no other name, as in formulas. */
  const isCalled = (name, wanted) =>
    name.toLowerCase() === wanted.toLowerCase();
  const area = ({ sheet, range, whole }) => {
    const where = sheet
      ? book.aWorksheets.find((one) => isCalled(one.getName(), sheet))
      : book.getActiveWs();
    if (!where) throw new Error(`There is no sheet "${sheet}"`);
    if (whole) return wholeSheet(where.getId());
    const found = where.getRange2(range)?.getBBox0();
    if (!found) throw new Error(`There are no cells "${range}"`);
    return box(where.getId(), found);
  };

  /** Whether they are this person's now. Somebody else may be first. */
  const ask = (wanted) =>
    new Promise((resolve) => {
      locks.lock(wanted, resolve);
      setTimeout(resolve, ANSWER_MS, false);
    });

  /** Whether they still are. Alone, the editor does not keep a list. */
  const { kLockTypeMine } = frame.AscCommon.c_oAscLockTypes;
  const isOurs = (one) =>
    !locks.getCollaborativeEditing() ||
    locks.m_arrNeedUnlock2.some(({ Element }) => Element.guid === one.guid) ||
    locks.getLockIntersection(one, kLockTypeMine, false) !== false;

  return {
    /** Resolves when this person has all of them. Throws when somebody else keeps one.
        @param areas {sheet, range}, {sheet, whole: true}, {newSheet: true} or
        {newName: true}
        @param rest waits until the editor has taken in what others did. When that was
        already on its way, it lets go of the cells again, and they are asked for anew. */
    async take(areas, rest) {
      const wanted = areas.map((one) => {
        if (one.newSheet) return newSheet();
        return one.newName ? newName() : area(one);
      });
      if (wanted.length === 0) return rest();
      const end = Date.now() + PATIENCE_MS;
      for (;;) {
        if (await ask(wanted)) {
          await rest();
          if (wanted.every(isOurs)) return;
        }
        if (Date.now() > end)
          throw new Error("Somebody is editing these cells.");
        for (const lock of wanted) lock.guid = frame.AscCommon.CreateGUID();
        // Not at the same moment as another tab that waits for the same cells.
        await wait(60 + Math.random() * 120);
      }
    },

    /** Asks once for the cells that these changes are about. Other changes than those of
        cells, such as rows that were taken out, get the whole sheet.
        @param changes as the editor keeps them. Some are about other things, such as a
        shape, and are not asked for. */
    async takeFor(changes) {
      const boxes = new Map();
      const sheets = new Set();
      for (const { oClass, oData, nSheetId, oRange: at } of changes) {
        // In a sheet that was added or taken out, it is with the rest.
        const sheet = nSheetId ?? oData?.sheetId ?? oData?.sheetid;
        if (!sheet) continue;
        if (oClass !== cells.g_oUndoRedoCell || !at) {
          sheets.add(sheet);
          continue;
        }
        const { c1, r1, c2, r2 } = boxes.get(sheet) ?? at;
        boxes.set(sheet, {
          c1: Math.min(c1, at.c1),
          r1: Math.min(r1, at.r1),
          c2: Math.max(c2, at.c2),
          r2: Math.max(r2, at.r2),
        });
      }
      const wanted = [
        ...[...sheets].map(wholeSheet),
        ...[...boxes]
          .filter(([sheet]) => !sheets.has(sheet))
          .map(([sheet, all]) => box(sheet, all)),
      ];
      return wanted.length === 0 || ask(wanted);
    },
  };
}
