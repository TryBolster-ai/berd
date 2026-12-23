/* Going on with writing after a picture or a chart was put in.

   A new picture stays selected, so that its size can be changed at once. The editor threw
   away the first letter that was typed then, and put the rest in front of the picture. Now
   the text goes on behind it, as everywhere else. The arrows leave a picture that stands
   in the text, too. One that floats is still moved with them. In a shape, and in the title
   of a chart, typing writes there as before. */

/** @param frame the window that the editor runs in */
export function mendWritingOn(frame) {
  const document = frame.AscCommonWord.CDocument.prototype;

  /** The picture or chart that is selected as a whole. */
  const selected = ({ DrawingObjects: drawings }) => {
    const [only, second] = drawings.selectedObjects;
    if (!only || second || !(only.isImage() || only.isChart())) return;
    // Somebody writes in the title of the chart, or has picked a part of it.
    if (drawings.selection.chartSelection || drawings.selection.cropSelection)
      return;
    return only.parent;
  };
  const leave = (doc, picture, { before = false } = {}) => {
    picture.GoToText(before);
    doc.DrawingObjects.resetSelection();
  };

  for (const name of ["EnterText", "AddNewParagraph"]) {
    const write = document[name];
    document[name] = function (...what) {
      const picture = selected(this);
      if (picture) leave(this, picture);
      return write.apply(this, what);
    };
  }

  for (const [name, before] of [
    ["MoveCursorLeft", true],
    ["MoveCursorRight", false],
  ]) {
    const move = document[name];
    document[name] = function (select, ...how) {
      const picture = selected(this);
      if (select || !picture?.IsInline())
        return move.call(this, select, ...how);
      leave(this, picture, { before });
      this.UpdateSelection();
      this.UpdateInterface();
    };
  }
}
