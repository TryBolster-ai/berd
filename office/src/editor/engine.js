import { createCells } from "./cells.js";
import { createGrid } from "./grid.js";
import { createChartData } from "./chartData.js";
import { holdKeys, isClick, isUndo } from "./heldKeys.js";
import { mendLines } from "./lines.js";
import { waitForLine } from "./lockedLine.js";
import { createLocking } from "./locking.js";
import { createNarrow } from "./narrow.js";
import { createOnlyReading } from "./onlyReading.js";
import { drawPages } from "./pages.js";
import { mendRefusedStep } from "./refusedStep.js";
import { noticeStop } from "./stopping.js";
import { mendTakingBack } from "./takingBack.js";
import { askWhoseCell } from "./typing.js";
import { mendUndo } from "./undo.js";
import { keepUndoFromCells } from "./undoAndCells.js";
import { createWriter } from "./write.js";

/* Everything that relies on names inside the editors. No other file uses one, except the
   scripts in commands/ and places/, which only use the editors' published interface for
   macros, and the files here that mend one thing each: cells.js, chartData.js,
   clipboard.js, document.js (with the files it brings in), grid.js (with copying.js,
   filtering.js, fitting.js, formulas.js and looker.js), heldKeys.js, icons.js, inner.js,
   lines.js, lockedLine.js, locking.js, missing.js, narrow.js (with swipes.js),
   onlyReading.js, pages.js, refusedStep.js, sheet.js (with noMarks.js, sheetColors.js,
   sheetKeys.js and sheetPasting.js), slides.js (with show.js and the others for slides),
   stopping.js, takingBack.js, typing.js, undo.js, undoAndCells.js and write.js. What the
   scripts for slides need beyond the published interface is in commands/slides/inside.js.
   After an update of the editors, look here first.

   `core` is the editor's own object, the same that its buttons call. */

/** What a person may still do in a file they only look at. */
const LOOK_ONLY = 128;
const FREE = 0;
/** How often somebody who edits alone sends what they typed. The editor's own times are
    2 seconds and 1 second. What was not sent is lost when the computer stops. */
const SEND_EVERY_MS = 1_000;
const SEND_AFTER_PAUSE_MS = 400;
/** Off is 0. In that case someone who only looks never sees the changes of others. */
const LIVE = 1;

const [LIGHT, NORMAL, DARK] = [-1, false, true];
const PATIENCE_MS = 10_000;
const LOOK_MS = 10;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tells the editor where a picture is. Also needed while it still loads: a picture it
    knows nothing about later, it would ask a server for, and wait forever.
    @param frame the window that the editor runs in */
export const addPicture = (frame, name, url) =>
  frame.AscCommon.g_oDocumentUrls.addImageUrl(name, url);

/** @param frame the window that the editor runs in */
export function createEngine({ kind, frame, canEdit }) {
  const core = () => frame.editor ?? frame.Asc.editor;
  const common = frame.AscCommon;
  const isSheet = kind === "sheet";
  /** Who has changed what, as the editor sees it. */
  const together = () => common.CollaborativeEditing;

  const heard = () => core().CoAuthoringApi._CoAuthoringApi;

  const hasUnread = () => {
    const sheet = isSheet && core().collaborativeEditing;
    return sheet ? sheet.haveOtherChanges() : together().Have_OtherChanges();
  };

  let isStopped = false;
  /** Set once the file is on screen, see stopping.js. */
  let stop = null;
  /** In spreadsheets, and only for somebody who may edit. */
  let cells = null;
  /** The same: whose cell it is that somebody types in, see typing.js. */
  let cell = null;
  /** What was typed and waits, see heldKeys.js. */
  let keys = null;
  /** What undo.js says about undo at this moment. */
  let undoing = null;
  /** Also while HQ cannot be reached. Then it is right that things wait. */
  let isReadOnly = false;
  let narrow = null;
  /** In spreadsheets, what the scripts in commands/ find as `Grid`. */
  let grid = null;
  /** In documents and slides, the window with the numbers of a chart. */
  let chart = null;

  const isUndoing = () => Boolean(undoing?.isUndoing());
  /** Whether the editor would drop this key now, or do it before an undo that was pressed
      earlier. */
  const isDeaf = (e) =>
    core().isLongAction() ||
    // More undo waits by itself, see presses.js.
    (!isUndo(e) && (isUndoing() || together().Get_GlobalLock()));

  const isTypingInCell = () => isSheet && core().asc_getCellEditMode();
  /** It is not known yet whose cell it is, see typing.js. */
  const isAsking = () =>
    isTypingInCell() && core().collaborativeEditing.getGlobalLockEditCell();

  /** Whether the editor is in the middle of something. A command in between would be
      cut short, and the editor would wait for its end forever.
      @param reading somebody typing in a cell is no reason to wait */
  const isBusy = (reading = false) => {
    const editor = core();
    if (editor.isLongAction() || common.g_font_loader.isWorking()) return true;
    if (canEdit && (isUndoing() || together().Get_GlobalLock())) return true;
    // Sheets do not merge what two people do, so nothing may be on its way at all.
    // Waiting for that in text would never end while somebody else types.
    return (
      (!reading && isTypingInCell()) ||
      (isSheet && ((canEdit && !editor.canSave) || hasUnread()))
    );
  };

  const markLooking = createOnlyReading({ kind, frame });
  const locking = createLocking({
    isTyping: isTypingInCell,
    isAsking,
    isHolding: () => Boolean(keys?.isHolding()),
    closeCell: () => core().asc_closeCellEditor(),
    restrict: (on) => core().asc_setRestriction(on ? LOOK_ONLY : FREE),
  });

  const engine = {
    core,
    frame,
    isBusy,
    hasUnread,
    isStopped: () => isStopped,

    /** @param isReady something else to wait for */
    async idle({ reading = false, isReady = () => true } = {}) {
      const end = Date.now() + PATIENCE_MS;
      for (; isBusy(reading) || !isReady(); await wait(LOOK_MS))
        if (Date.now() > end)
          throw new Error(
            isTypingInCell() && !reading
              ? "Somebody is typing in a cell. Finish it with Enter, then try again."
              : "The editor is busy. Try again in a moment.",
          );
    },

    /** Whether everything in the list is in the file on screen. It gets messages a
        moment after they were sent, and works them in between two keys. */
    hasAll: (count) => heard().syncChangesIndex >= count && !hasUnread(),

    /** Whether something here was not handed over yet, also a cell that is being
        typed in. */
    hasUnsent: () =>
      canEdit &&
      ((!core().canSave && !isStopped) ||
        common.History.Have_Changes() ||
        isTypingInCell() ||
        Boolean(keys?.isHolding()) ||
        Boolean(chart?.isChanged())),

    /** Takes what was typed in a cell, as Enter would.
        @param ifAway only when the person has gone on to something outside the frame,
        such as writing to an agent. Whoever is still typing is not cut short.
        @param atOnce also when it is not known yet whose cell it is, see typing.js. Only
        when nobody else gets to see it. */
    endTyping({ ifAway = false, atOnce = false } = {}) {
      if (!isTypingInCell() || (ifAway && frame.document.hasFocus())) return;
      if (!atOnce && isAsking())
        setTimeout(engine.endTyping, LOOK_MS, { ifAway });
      else core().asc_closeCellEditor();
    },

    /** Hands over now what would wait for a pause, and ends typing in a cell. */
    sendNow({ atOnce = false } = {}) {
      if (!canEdit) return;
      if (atOnce) {
        core().asc_setRestriction(FREE);
        // No cell opens for what was typed while there is still one to come.
        undoing?.giveUp();
        cell?.stopAsking();
        keys?.letGo();
      }
      engine.endTyping({ atOnce });
      chart?.finish();
      if (core().canSave && common.History.Have_Changes())
        core().asc_Save(true);
    },

    /** Once the file is on screen.
        @param onStopped when the editor gives up, after a mistake of its own or because a
        part of it did not come, see stopping.js. From then on it takes in nothing, sends
        nothing, and what is on screen may be half of it.
        @param onTaken somebody else was first in a cell: "typing" or "undo" says what
        did not happen */
    begin({ onStopped, onTaken }) {
      const editor = core();
      stop = noticeStop({
        core: editor,
        frame,
        firstWaiting: () => (isReadOnly ? null : (keys?.first() ?? null)),
        onStopped(why) {
          isStopped = true;
          onStopped(why);
        },
      });
      narrow = createNarrow({ kind, core: editor, frame });
      markLooking(!canEdit);
      if (isSheet) {
        grid = createGrid({ core: editor, frame });
        frame.Grid = grid.tools;
      }
      if (canEdit) {
        const isLineTaken =
          kind === "document"
            ? waitForLine(editor.WordControl.m_oLogicDocument)
            : () => false;
        if (isSheet) {
          mendTakingBack({ core: editor, frame });
          mendLines({ core: editor, frame });
          cells = createCells({ core: editor, frame });
          cell = askWhoseCell({
            core: editor,
            frame,
            onTaken: () => onTaken("typing"),
          });
        }
        keys = holdKeys({
          core: editor,
          frame,
          // Only the question whose cell it is makes the editor drop a click.
          mustWait: (e) =>
            Boolean(cell?.mustWait(e)) ||
            (!isClick(e) && (isDeaf(e) || locking.isNew() || isLineTaken(e))),
          isRefused: cell?.isRefused,
          onWaiting: cell?.onWaiting,
        });
        const document = isSheet
          ? editor.wb
          : editor.WordControl.m_oLogicDocument;
        if (!isSheet) {
          chart = createChartData({ core: editor, frame, document });
          const history = common.History;
          mendRefusedStep({ document, together: together(), history });
        }
        undoing = mendUndo({
          core: editor,
          document,
          names: isSheet
            ? { undo: "undo", redo: "redo" }
            : { undo: "Document_Undo", redo: "Document_Redo" },
          together: together(),
          hasUnsent: () => common.History.Have_Changes(),
          hasUnread,
          takeIn: () =>
            isSheet
              ? editor.collaborativeEditing.applyChanges()
              : together().Apply_Changes(),
          // What keeps two people from changing one slide at once. A new slide gets it
          // first of all. When that is taken back with the slide, redo brings back a
          // slide without it, and the editor stops.
          isKept: ({ Type }) => Type === frame.AscDFH.historyitem_SlideSetLocks,
          isNote: ({ Type }) =>
            Type === frame.AscDFH.historyitem_TableId_Description,
          takeCells: async (changes) => !cells || cells.takeFor(changes),
          onTaken: () => onTaken("undo"),
        });
        if (isSheet) keepUndoFromCells({ core: editor, isUndoing });
        editor.autoSaveGapFast = SEND_EVERY_MS;
        editor.intervalWaitAutoSave = SEND_AFTER_PAUSE_MS;
      } else {
        editor.asc_SetFastCollaborative(true);
        editor.asc_setAutoSaveGap(LIVE);
        // What somebody wrote can need a font that has to be fetched first. When the
        // editor takes in the next change before it is there, it waits forever and
        // shows nothing new any more.
        const takeIn = editor._autoSaveInner;
        editor._autoSaveInner = () => {
          if (!editor.isLongAction()) takeIn.call(editor);
        };
      }
    },

    /** A script did not come that it cannot be without, see missing.js. */
    giveUp: () => stop?.({ isUnreached: true }),

    /** The whole file in the editor's own form, as it is this moment. */
    text() {
      const text = core().asc_nativeGetFile();
      if (!text || text.length < 20)
        throw new Error("The editor gave an empty file");
      return typeof text === "string" ? new TextEncoder().encode(text) : text;
    },

    /** For a PDF, see pages.js. */
    drawPages: () =>
      narrow.asPages(() => drawPages({ kind, core: core(), frame })),

    /** See locking.js. */
    setReadOnly(on) {
      isReadOnly = on;
      locking.set(on);
      markLooking(on);
    },
    /** On a phone, see narrow.js. */
    setNarrow: (on) => narrow.set(on),
    /** Also for new colours of the same theme: what the editor draws itself, such as
        rulers, only changes when it is handed the colours again. */
    setTheme(id) {
      const { Themes } = frame.Common.UI;
      Themes.setTheme(id);
      core().asc_setSkin(Themes.getThemeColors());
    },
    /** The same colour for a person's cursor here as for their face in HQ.
        @param user the id without the number of the tab */
    setColorOf(user, color) {
      const [r, g, b] = [1, 3, 5].map((i) =>
        parseInt(color.slice(i, i + 2), 16),
      );
      // The editor makes three shades for everybody and has no way to set all of them.
      for (const shade of [LIGHT, NORMAL, DARK])
        Object.assign(common.getUserColorById(user, "", shade), { r, g, b });
    },
    undo: () => (isSheet ? core().asc_Undo() : core().Undo()),
    redo: () => (isSheet ? core().asc_Redo() : core().Redo()),
    /** The first line is for when the keyboard was outside of the editors. HQ can only
        hand it to the page around this one, and what was typed went nowhere. */
    focus() {
      frame.focus();
      core().asc_enableKeyEvents(true);
    },

    selectedText: () => core().asc_GetSelectedText() ?? "",
    /** On a slide, also the one that somebody writes in. By the ids that the published
        interface gives them too. */
    selectedShapes: () =>
      core()
        .WordControl.m_oLogicDocument.GetCurrentSlide?.()
        ?.graphicObjects.selectedObjects.map((shape) => shape.Get_Id()) ?? [],
    /** Which slide is on screen, for the cursor. The other kinds need nothing. */
    slide: () => (kind === "slides" ? { slide: core().getCurrentPage() } : {}),
    /** The published interface can do this too, but stops at a slide that was added a
        moment ago. */
    showSlide: (slide) => core().WordControl.GoToPage(slide),
    /** Finding something leaves marks on every place that has the same words. */
    endSearch() {
      if (isSheet) return;
      core().asc_endFindText();
      // On a slide, words in a shape that nobody was in are selected, but not drawn so.
      if (kind === "slides")
        core().WordControl.m_oLogicDocument.UpdateSelection();
    },
    /** Selects cells as clicks on the tab and on the grid do. A script for macros can do
        that too, but then the old tab stays marked, the old cells as well, and the box
        with the name of the cell keeps the old one. Hidden sheets stay hidden: showing
        one would change the file.
        @param sheet its name, or the one that is open
        @returns whether they are there and can be shown */
    selectCells({ sheet: name, range }) {
      const { wb, wbModel: all } = core();
      const sheet = name ? all.getWorksheetByName(name) : all.getActiveWs();
      const cells = sheet?.getRange2(range);
      if (!cells || sheet.getHidden()) return false;
      core().asc_showWorksheet(sheet.getIndex());
      wb.getWorksheet().setSelection(cells.getBBox0());
      return true;
    },
    /** Opens the sheet that a chart or picture is on and scrolls there.
        @param nth in the order of the published interface
        @returns whether it can be shown */
    showDrawing({ sheet: name, nth }) {
      const sheet = core().wbModel.getWorksheetByName(name);
      const { from } = sheet?.Drawings[nth] ?? {};
      if (!from || sheet.getHidden()) return false;
      core().asc_showWorksheet(sheet.getIndex());
      const { col, row } = from;
      core().wb.getWorksheet()._scrollToRange(sheet.getCell3(row, col).bbox);
      return true;
    },
    /** Scrolls to where somebody else is. What this person selected stays.
        @param user as the editor names them
        @param where what `slide` gave on their side */
    showOther(user, where) {
      const control = core().WordControl;
      if (kind === "slides") {
        if (where.slide >= 0) engine.showSlide(where.slide);
      } else if (isSheet) {
        const { sheetId, ranges } =
          core().collaborativeEditing.m_aForeignCursorsData[user] ?? {};
        const sheet = core().wbModel.getWorksheetById(sheetId);
        if (!sheet || !ranges) return;
        core().asc_showWorksheet(sheet.getIndex());
        core().wb.getWorksheet()._scrollToRange(ranges[0]);
      } else {
        const at = control.m_oDrawingDocument.CollaborativeTargets.find(
          ({ Id }) => Id === user,
        );
        if (at) control.ScrollToPosition(at.X, at.Y, at.Page, at.Size);
      }
    },

    /** Runs a script that only reads. It gets the published interface. */
    read: (script, args) =>
      new frame.Function("Api", "args", `return (${script})(args)`)(
        core().getJsApi(),
        args,
      ),

    /** Runs a script that changes the file, see write.js. */
    write: createWriter({
      core,
      kind,
      frame,
      within: (work) => (grid ? grid.within(work) : work()),
    }),

    /** Asks for cells the way the grid does, see cells.js. */
    async lockCells(areas) {
      await cells.take(areas, engine.idle);
    },
  };
  return engine;
}
