/* Asks for cells the way the grid does when somebody types in one. Scripts do not, and
   then two people see different numbers in the same cell. */

/** How long to wait for somebody else, who is often done with a cell a moment later. */
const PATIENCE_MS = 6_000;
/** For one answer. */
const ANSWER_MS = 5_000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the editor calls the places that can be asked for. */
function namesOf({ core, frame }) {
  const { collaborativeEditing: locks, wbModel: book } = core;
  const cells = frame.AscCommonExcel;
  const types =
    frame.AscCommon.c_oAscLockTypeElem ??
    cells.c_oAscLockTypeElem ??
    frame.Asc.c_oAscLockTypeElem;
  const newSheet = () =>
    locks.getLockInfo(
      types.Sheet,
      null,
      cells.c_oAscLockAddSheet,
      cells.c_oAscLockAddSheet,
    );
  const area = ({ sheet, range }) => {
    const where = sheet ? book.getWorksheetByName(sheet) : book.getActiveWs();
    if (!where) throw new Error(`There is no sheet ${sheet}`);
    const box = where.getRange2(range)?.getBBox0();
    if (!box) throw new Error(`There is no range ${range}`);
    const { c1, r1, c2, r2 } = box;
    return locks.getLockInfo(
      types.Range,
      null,
      where.getId(),
      new cells.asc_CCollaborativeRange(c1, r1, c2, r2),
    );
  };
  return (wanted) => (wanted.newSheet ? newSheet() : area(wanted));
}

/** Resolves when this person has all of them. Throws when somebody else keeps one.
    @param core the editor, see engine.js
    @param frame the window that the editor runs in
    @param areas {sheet, range}, or {newSheet: true}
    @param whenRefused see bridge.js */
export async function lockCells({ core, frame, areas, whenRefused }) {
  const wanted = areas.map(namesOf({ core, frame }));
  if (wanted.length === 0) return;
  const ask = () =>
    new Promise((resolve) => {
      const names = wanted.map(({ guid }) => guid);
      whenRefused((keys) => {
        if (keys.some((key) => names.includes(key))) resolve(false);
      });
      core.collaborativeEditing.lock(wanted, resolve);
      setTimeout(resolve, ANSWER_MS, false);
    });
  const end = Date.now() + PATIENCE_MS;
  while (!(await ask())) {
    if (Date.now() > end) throw new Error("Somebody is editing these cells.");
    for (const lock of wanted) lock.guid = frame.AscCommon.CreateGUID();
    // Not at the same moment as another tab that waits for the same cells.
    await wait(60 + Math.random() * 120);
  }
}
