/* Lists that somebody pastes into slides from a web page, Google Docs or Google Slides.
   The editor knows them in documents, and on slides it left out the bullets, the numbers
   and how far each line is moved in. So a pasted list came out as plain lines.

   Not kept: a list of numbers that does not start with 1. */

const LISTS = "ul, ol";
const DEEPEST = 8;
/** The editor's numbers for a dot, and for each way of counting. */
const DOT = { Type: 0, SubType: 1 };
const COUNTING = {
  decimal: 1,
  "upper-roman": 3,
  "upper-alpha": 4,
  "lower-alpha": 6,
  "lower-roman": 7,
};

export function keepPastedLists({ frame }) {
  takeLists(frame);
  keepLastLine(frame);
}

function takeLists({ AscCommon, AscFormat, Node, getComputedStyle }) {
  const taking = AscCommon.PasteProcessor.prototype;

  const bulletOf = (list, item) => {
    if (list.localName === "ul") return DOT;
    const { listStyleType } = getComputedStyle(item);
    return { Type: 1, SubType: COUNTING[listStyleType] ?? COUNTING.decimal };
  };
  const depthOf = (list) => {
    let depth = 0;
    for (let at = list.parentElement; at; at = at.parentElement)
      if (at.matches(LISTS)) depth++;
    return Math.min(depth, DEEPEST);
  };

  // The editor takes the HTML apart piece by piece with this, and puts each piece of text
  // at the end of the last text box that it made. It gives every level the same margin.
  const { _Execute: takeApart } = taking;
  taking._Execute = function (node, ...rest) {
    const answer = takeApart.call(this, node, ...rest);
    const [, , , , boxes] = rest;
    const isText = node.nodeType === Node.TEXT_NODE && node.nodeValue.trim();
    const item = isText && node.parentElement?.closest("li");
    const list = item ? item.closest(LISTS) : null;
    const line = list && boxes?.at(-1)?.txBody?.content.GetLastParagraph();
    // A line can have several pieces, bold ones for example.
    if (line && line.Pr.Lvl === undefined) {
      const depth = depthOf(list);
      const bullet = bulletOf(list, item);
      line.Set_PresentationLevel(depth);
      line.Add_PresentationNumbering(
        AscFormat.fGetPresentationBulletByNumInfo(bullet),
      );
      const { Left: step } = line.Pr.Ind;
      line.Set_Ind({ Left: step * (depth + 1), FirstLine: -step }, false);
    }
    return answer;
  };
}

/** The last pasted line went into the line where the cursor was and took over its look, so
    a list lost the bullet or the level of its last line. That is right in the middle of a
    line, but behind the end there is nothing whose look it should take over. */
function keepLastLine({ AscCommonWord }) {
  const pasted = AscCommonWord.CSelectedContent.prototype;
  const { private_InsertCommon: insert } = pasted;
  pasted.private_InsertCommon = function () {
    const last = this.Elements.at(-1);
    const line = this.Run.GetParagraph();
    line.RemoveSelection();
    line.MoveCursorToAnchorPos(this.AnchorPos);
    const isWhole =
      this.Elements.length > 1 &&
      last.Element.IsParagraph() &&
      !last.SelectedAll &&
      line.IsCursorAtEnd();
    if (isWhole) last.SelectedAll = true;
    insert.call(this);
    if (!isWhole) return;
    const text = last.Element.GetParent();
    const at = last.Element.GetIndex();
    if (!text.GetElement(at + 1)?.IsEmpty()) return;
    text.RemoveFromContent(at + 1, 1);
    text.CurPos.ContentPos = at;
  };
}
