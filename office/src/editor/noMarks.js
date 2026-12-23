/** Keeps the editor from colouring what somebody else wrote in a shape or a chart. It
    marks that in green until the next change, so whoever opened a file saw a green stripe
    behind the title of every new chart. In HQ, the faces and cursors show who does what.
    @param core the editor, see engine.js
    @param frame the window that the editor runs in */
export function dropMarks({ core, frame }) {
  const changes = frame.AscCommon.CollaborativeEditing;
  // From before, when the file was opened with what others had changed in it. Each drawing
  // is kept as a picture of itself, which has the marks as well.
  changes.Clear_CollaborativeMarks();
  for (const { Drawings } of core.wbModel.aWorksheets)
    for (const { graphicObject } of Drawings) {
      graphicObject.cachedImage = null;
      // Charts have one of their own.
      graphicObject.removeCachedCanvas?.();
    }
  // The editor tells this list of every text it has just marked.
  changes.Add_ChangedClass = (text) => text.Clear_CollaborativeMarks();
}
