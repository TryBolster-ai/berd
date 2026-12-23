/* Runs a script that changes the file, for what an agent decided. Whatever it did is one
   step for undo, and nothing at all when it failed.

   A new slide or sheet opens by itself. That is good for whoever asked from the panel
   beside the file, and bad for whoever is writing in the file at that moment: their next
   words went into the new sheet, or nowhere. They stay where they are. */

/** @param core the editor, see engine.js
    @param within runs what it gets, with things around it that the scripts of this kind
    of file need, see grid.js */
export function createWriter({ core, kind, frame, within = (work) => work() }) {
  const slides = () => core().WordControl.m_oLogicDocument;

  /** Text and sheets do this by themselves after taking something back halfway. Slides
      went on showing what was not in the file any more. */
  const drawAgain = () => {
    const { History } = frame.AscCommon;
    const changes = History.getGroupChanges();
    History.resetGroupChanges();
    if (changes.length === 0) return;
    slides().Recalculate(History.Get_RecalcData(null, changes));
    slides().Document_UpdateSelectionState();
    slides().Document_UpdateInterfaceState();
  };

  /** @returns goes back to where the person is now, if a script went elsewhere */
  const stay = {
    document: () => () => {},
    sheet() {
      const { wbModel: all } = core();
      const sheet = all.getActiveWs();
      return () => {
        if (all.getActiveWs() !== sheet)
          core().asc_showWorksheet(sheet.getIndex());
      };
    },
    slides() {
      const slide = slides().GetCurrentSlide();
      const cursor = slides().Save_DocumentStateBeforeLoadChanges();
      return () => {
        const at = slides().Slides.indexOf(slide);
        if (at < 0 || at === slides().CurPage) return;
        slides().CurPage = at;
        slides().bGoToPage = true;
        slides().Load_DocumentStateAfterLoadChanges(cursor);
      };
    },
  }[kind];

  return function write(script, args) {
    const editor = core();
    const safe = `function(args){try{return{ok:true,value:JSON.stringify((${script})(args))}}catch(e){return{ok:false,error:String(e&&e.message||e)}}}`;
    const goBack = frame.document.hasFocus() ? stay() : () => {};
    let result;
    editor.startGroupActions();
    try {
      result = within(() =>
        editor.native_callCommand(safe, JSON.stringify(args)),
      );
    } catch (err) {
      result = { ok: false, error: String(err.message ?? err) };
    } finally {
      // Not undo: in slides that takes back what the person did last, when the script had
      // not changed anything yet.
      if (result?.ok) {
        goBack();
        editor.endGroupActions();
      } else {
        editor.cancelGroupActions();
        if (kind === "slides") drawAgain();
      }
    }
    if (!result?.ok)
      throw new Error(result?.error || "The editor did not do that");
    return JSON.parse(result.value);
  };
}
