/* What an agent can do in a document. `run` happens inside the editor, which gives it
   `Api`, the editors' published interface, and the step. It can use nothing else from
   this file, because only its text gets there. It says in a sentence what it did, and
   throws one when it could not: then none of the steps count. */

export const STEPS = {
  addText: {
    run: ({ paragraphs, after }) => {
      const doc = Api.GetDocument();
      let at = doc.GetElementsCount();
      if (after) {
        const found = [...Array(at).keys()].find((i) => {
          const element = doc.GetElement(i);
          return (
            element.GetClassType() === "paragraph" &&
            element.GetText().includes(after)
          );
        });
        if (found === undefined)
          throw new Error(`No paragraph has the words "${after}"`);
        at = found + 1;
      }
      for (const { text, style } of paragraphs) {
        const paragraph = Api.CreateParagraph();
        paragraph.AddText(String(text));
        const wanted = style && doc.GetStyle(style);
        if (style && !wanted) throw new Error(`There is no style "${style}"`);
        if (wanted) paragraph.SetStyle(wanted);
        doc.AddElement(at++, paragraph);
      }
      return `Added ${paragraphs.length} paragraph${paragraphs.length === 1 ? "" : "s"}.`;
    },
  },
  replaceText: {
    // SearchAndReplace says that it worked and changes nothing while others have the
    // file open.
    run: ({ find, replace }) => {
      const places = Api.GetDocument().Search(find, true);
      if (places.length === 0)
        throw new Error(`The document does not say "${find}"`);
      // From the end, so that the places before stay where they are. The new words go in
      // first and take over how the old ones look.
      for (const place of places.reverse()) {
        const old = place.GetRange(0, find.length);
        place.AddText(replace, "after");
        old.Delete();
      }
      return `Replaced "${find}" ${places.length} time${places.length === 1 ? "" : "s"}.`;
    },
  },
};

/** Tables as rows with bars between the cells, the way agents write them. */
export function read() {
  const doc = Api.GetDocument();
  const said = [];
  for (let i = 0; i < doc.GetElementsCount(); i++) {
    const element = doc.GetElement(i);
    if (element.GetClassType() === "table") {
      for (let r = 0; r < element.GetRowsCount(); r++) {
        const row = element.GetRow(r);
        const cells = [];
        for (let c = 0; c < row.GetCellsCount(); c++) {
          const content = row.GetCell(c).GetContent();
          const words = [];
          for (let e = 0; e < content.GetElementsCount(); e++)
            words.push(content.GetElement(e).GetText?.().trim() ?? "");
          cells.push(words.join(" "));
        }
        said.push(`| ${cells.join(" | ")} |`);
      }
    } else if (element.GetText)
      said.push(element.GetText().replace(/[\r\n]+$/, ""));
  }
  return said.join("\n");
}
