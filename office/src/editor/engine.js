import { lockCells } from "./cells.js";
import { mendUndo } from "./undo.js";

/* Everything that relies on names inside the editors. No other file uses one, except the
   scripts in commands/, which only use the editors' published interface for macros, and
   undo.js and cells.js here. After an update of the editors, look here first.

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

  const isTypingInCell = () => isSheet && core().asc_getCellEditMode();

  /** Whether the editor is in the middle of something. A command in between would be
      cut short, and the editor would wait for its end forever.
      @param reading somebody typing in a cell is no reason to wait */
  const isBusy = (reading = false) => {
    const editor = core();
    if (editor.isLongAction() || common.g_font_loader.isWorking()) return true;
    if (canEdit && (editor.forceSaveUndoRequest || together().Get_GlobalLock()))
      return true;
    // Sheets do not merge what two people do, so nothing may be on its way at all.
    // Waiting for that in text would never end while somebody else types.
    return (
      (!reading && isTypingInCell()) ||
      (isSheet && ((canEdit && !editor.canSave) || hasUnread()))
    );
  };

  const engine = {
    core,
    frame,
    isBusy,
    hasUnread,
    isStopped: () => isStopped,

    /** @param isReady something else to wait for */
    async idle({ reading = false, isReady = () => true } = {}) {
      const end = Date.now() + PATIENCE_MS;
      for (; isBusy(reading) || !isReady(); await wait(10))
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
        isTypingInCell()),

    /** Takes what was typed in a cell, as Enter would.
        @param ifAway only when the person has gone on to something outside the frame,
        such as writing to an agent. Whoever is still typing is not cut short. */
    endTyping({ ifAway = false } = {}) {
      if (!isTypingInCell() || (ifAway && frame.document.hasFocus())) return;
      core().asc_closeCellEditor();
    },

    /** Hands over now what would wait for a pause, and ends typing in a cell. */
    sendNow() {
      if (!canEdit) return;
      engine.endTyping();
      if (core().canSave && common.History.Have_Changes())
        core().asc_Save(true);
    },

    /** Once the file is on screen.
        @param onStopped when the editor gives up, after a mistake of its own. From then on
        it takes in nothing, sends nothing, and what is on screen may be half of it. */
    begin(onStopped) {
      const editor = core();
      const setViewMode = editor.asc_setViewMode;
      editor.asc_setViewMode = (on) => {
        setViewMode.call(editor, on);
        if (!on || isStopped) return;
        isStopped = true;
        onStopped();
      };
      if (canEdit) {
        const document = isSheet
          ? editor.wb
          : editor.WordControl.m_oLogicDocument;
        mendUndo({
          core: editor,
          document,
          redoName: isSheet ? "redo" : "Document_Redo",
          together: together(),
          // An undo in the middle of writing a formula, where a click on a cell means
          // something else, stops the editor for good.
          hasUnsent: () => common.History.Have_Changes() || isTypingInCell(),
          hasUnread,
          takeIn: () =>
            isSheet
              ? editor.collaborativeEditing.applyChanges()
              : together().Apply_Changes(),
          // What keeps two people from changing one slide at once. A new slide gets it
          // first of all. When that is taken back with the slide, redo brings back a
          // slide without it, and the editor stops.
          isKept: ({ Type }) => Type === frame.AscDFH.historyitem_SlideSetLocks,
        });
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

    /** The whole file in the editor's own form, as it is this moment. */
    text() {
      const text = core().asc_nativeGetFile();
      if (!text || text.length < 20)
        throw new Error("The editor gave an empty file");
      return typeof text === "string" ? new TextEncoder().encode(text) : text;
    },

    setReadOnly: (on) => core().asc_setRestriction(on ? LOOK_ONLY : FREE),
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
    focus: () => core().asc_enableKeyEvents(true),

    selectedText: () => core().asc_GetSelectedText() ?? "",
    /** Which slide is on screen, for the cursor. The other kinds need nothing. */
    slide: () => (kind === "slides" ? { slide: core().getCurrentPage() } : {}),
    /** Finding something leaves marks on every place that has the same words. */
    endSearch() {
      if (!isSheet) core().asc_endFindText();
    },
    /** Scrolls to where somebody else is. What this person selected stays.
        @param user as the editor names them
        @param where what `slide` gave on their side */
    showOther(user, where) {
      const control = core().WordControl;
      if (kind === "slides") {
        if (where.slide >= 0) control.GoToPage(where.slide);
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

    /** Runs a script that changes the file. Whatever it did is one step for undo, and
        nothing at all when it failed. */
    write(script, args) {
      const editor = core();
      const safe = `function(args){try{return{ok:true,value:JSON.stringify((${script})(args))}}catch(e){return{ok:false,error:String(e&&e.message||e)}}}`;
      let result;
      editor.startGroupActions();
      try {
        result = editor.native_callCommand(safe, JSON.stringify(args));
      } catch (err) {
        result = { ok: false, error: String(err.message ?? err) };
      } finally {
        // Not undo: in slides that takes back what the person did last, when the
        // script had not changed anything yet.
        if (result?.ok) editor.endGroupActions();
        else editor.cancelGroupActions();
      }
      if (!result?.ok)
        throw new Error(result?.error || "The editor did not do that");
      return JSON.parse(result.value);
    },

    /** Asks for cells the way the grid does, see cells.js. */
    async lockCells(areas, whenRefused) {
      await lockCells({ core: core(), frame, areas, whenRefused });
      await engine.idle();
    },
  };
  return engine;
}
