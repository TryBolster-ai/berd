/* What an agent can do in slides, see document.js. */

export const STEPS = {
  addSlide: {
    run: ({ title, lines = [] }) => {
      const show = Api.GetPresentation();
      const slide = Api.CreateSlide();
      const MM = 36_000;
      const none = () => Api.CreateStroke(0, Api.CreateNoFill());
      const add = (texts, { top, height, size, bold }) => {
        const width = show.GetWidth() / MM - 24;
        const box = Api.CreateShape(
          "rect",
          width * MM,
          height * MM,
          Api.CreateNoFill(),
          none(),
        );
        box.SetPosition(12 * MM, top * MM);
        const content = box.GetDocContent();
        texts.forEach((text, i) => {
          const paragraph = i ? Api.CreateParagraph() : content.GetElement(0);
          const words = Api.CreateRun();
          words.AddText(String(text));
          words.SetFontSize(size * 2);
          words.SetBold(bold);
          words.SetFill(Api.CreateSolidFill(Api.CreateRGBColor(30, 30, 30)));
          paragraph.AddElement(words);
          paragraph.SetJc("left");
          if (i) content.Push(paragraph);
        });
        slide.AddObject(box);
      };
      show.AddSlide(slide);
      add([title], { top: 10, height: 25, size: 32, bold: true });
      if (lines.length)
        add(lines, { top: 45, height: 90, size: 20, bold: false });
      return `Added slide ${show.GetSlidesCount()}, "${title}".`;
    },
  },
  replaceText: {
    // Slides cannot delete a place that a search found, as documents can. So this goes
    // through the pieces that a line is made of: a piece starts where the look of the
    // letters changes. The new words look like the first letter of the old ones.
    run: ({ find, replace }) => {
      const BREAK = "\r";
      const show = Api.GetPresentation();
      let count = 0;
      const replaceIn = (paragraph) => {
        const pieces = [];
        for (let i = 0; i < paragraph.GetElementsCount(); i++)
          if (paragraph.GetElement(i).GetClassType?.() === "run")
            pieces.push(paragraph.GetElement(i));
        const letters = pieces.flatMap((piece) =>
          piece
            .GetText()
            .split("")
            .map((letter) => ({ letter, piece })),
        );
        const text = letters.map(({ letter }) => letter).join("");
        const changed = new Set();
        // From the end, so that the places before stay where they are.
        let at = text.lastIndexOf(find);
        while (at >= 0) {
          const { piece } = letters[at];
          const added = replace.split("").map((letter) => ({ letter, piece }));
          for (const old of letters.splice(at, find.length, ...added))
            changed.add(old.piece);
          count++;
          at = at < find.length ? -1 : text.lastIndexOf(find, at - find.length);
        }
        for (const piece of changed) {
          const words = letters
            .filter((l) => l.piece === piece)
            .map(({ letter }) => letter)
            .join("");
          piece.ClearContent();
          words.split(BREAK).forEach((line, i) => {
            if (i) piece.AddLineBreak();
            piece.AddText(line);
          });
          // Something else than letters was in there and is gone now.
          if (piece.GetText() !== words)
            throw new Error(
              `The words around "${find}" cannot be changed here`,
            );
        }
      };
      for (let i = 0; i < show.GetSlidesCount(); i++)
        for (const shape of show.GetSlideByIndex(i).GetAllShapes()) {
          const content = shape.GetDocContent();
          for (let p = 0; p < (content?.GetElementsCount() ?? 0); p++)
            replaceIn(content.GetElement(p));
        }
      if (count === 0) throw new Error(`No slide says "${find}"`);
      return `Replaced "${find}" ${count} time${count === 1 ? "" : "s"}.`;
    },
  },
};

export function read() {
  const show = Api.GetPresentation();
  const said = [];
  for (let i = 0; i < show.GetSlidesCount(); i++) {
    said.push(`## Slide ${i + 1}`);
    for (const shape of show.GetSlideByIndex(i).GetAllShapes()) {
      const text = shape
        .GetDocContent()
        ?.GetText()
        .replace(/\r\n?/g, "\n")
        .trim();
      if (text) said.push(text);
    }
  }
  return said.join("\n");
}
