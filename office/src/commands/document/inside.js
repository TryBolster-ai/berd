/* What the steps for documents need and the editors' published interface has not. Every
   internal name of the editors in commands/document/ is in this file, so after an update
   of the editors this is the place to look. */

/** Whether somebody suggested to delete these words. They are still shown, struck out. */
export function isGone(piece) {
  const DELETED = 1;
  return piece.Run.GetReviewType() === DELETED;
}

/** Whether a new page begins in the middle of these words. As text that is one more new
    line, and an agent asked for page breaks would not see the ones that are there. */
export function breaksPage(piece) {
  return piece.Run.Content.some((element) => element.IsPageBreak?.());
}

/** Whether it is still in the document. Others may have deleted it. */
export function isThere(block) {
  return (block.Paragraph ?? block.Table).IsUseInDocument();
}

/** A part of the document with a page size or columns of its own ends with a certain
    paragraph. Without that paragraph it takes on the pages of the part below. */
export function endsPart(paragraph) {
  return Boolean(paragraph.Paragraph.Get_SectionPr?.());
}

/** Some steps have to put the cursor where they work. Whoever is writing gets theirs back,
    in the same words, wherever these are by then. */
export function keepCursor(work) {
  const { Document: all } = Api.GetDocument();
  const cursor = all.Save_DocumentStateBeforeLoadChanges();
  try {
    return work();
  } finally {
    all.Load_DocumentStateAfterLoadChanges(cursor);
    all.UpdateSelection();
  }
}

/** Takes a paragraph out of its list. The published interface can only put it in one. */
export function leaveList(paragraph) {
  paragraph.Paragraph.RemoveNumPr();
}

/** Makes everything that follows a suggestion of the agent, which people accept or reject
    one by one. The editor keeps that on, and the agent's name for whoever sits here, until
    it is told otherwise. So it is switched off at the end, whatever happened.
    @param on whether to suggest from now on */
export function suggestChanges(on) {
  if (on === Boolean(suggestChanges.isOn)) return;
  Api.GetDocument().SetAssistantTrackRevisions(on, "Agent");
  suggestChanges.isOn = on;
}

/** Whether the document has a table of contents that the editor can bring up to date. */
export function hasContents() {
  return Api.GetDocument().Document.GetAllTablesOfContentsInDoc().length > 0;
}

/** How many things a piece has in it: letters, and whatever else stands among them. */
export function countIn(piece) {
  return piece.Run.GetElementsCount();
}

/** Other words in the place of some letters of one piece. The published way selects them
    first and keeps a note of each place for ever, so that the hundredth change takes a
    hundred times as long as the first. */
export function swapInside(piece, { from, to, words }) {
  piece.Run.AddText(words, to);
  piece.Run.RemoveFromContent(from, to - from, true);
}
