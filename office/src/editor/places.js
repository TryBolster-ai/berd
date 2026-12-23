/* Where the person is in the file and what they have selected, and how to get to a place
   somebody else named: the other end of a comment, a link or a cursor.

   A place is made to be found again after others have typed. In a document it is the
   words themselves and roughly where they were, in a spreadsheet the sheet and the
   cells, and in slides the number of the slide with the words on it. When the words are
   gone, nothing happens.

   The scripts run inside the editor, like those in commands/. */

/** More would not help anybody who asks an agent about it. */
const LONGEST = 20_000;
const LONGEST_QUOTE = 200;
/** After the last key or click. Asking all the time would slow down typing. */
const PAUSE_MS = 200;

const SCRIPTS = {
  document: {
    selected: ({ longest, longestQuote }) => {
      const range = Api.GetDocument().GetRangeBySelect();
      const text = range?.GetText() ?? "";
      if (!text.trim()) return null;
      const line = text.split(/[\r\n\t]/).find((l) => l.trim());
      return {
        text: text.slice(0, longest),
        place: { quote: line.slice(0, longestQuote), at: range.GetStartPos() },
      };
    },
    goTo: ({ quote, at }) => {
      const found = Api.GetDocument()
        .Search(quote, true)
        .map((range) => ({ range, far: Math.abs(range.GetStartPos() - at) }))
        .sort((a, b) => a.far - b.far);
      found[0]?.range.Select();
    },
  },
  sheet: {
    selected: ({ longest }) => {
      const range = Api.GetSelection();
      const sheet = Api.GetActiveSheet().GetName();
      const address = range
        .GetAddress(false, false, "xlA1", false)
        .replace(/^.*!/, "");
      let text = "";
      let row = null;
      // A whole column has a million cells, and nearly all of them are empty. It throws
      // when the two have no cell in common.
      let used = null;
      try {
        used = Api.Intersect(range, Api.GetActiveSheet().GetUsedRange());
      } catch {}
      used?.ForEach((cell) => {
        if (text.length > longest) return;
        const value = cell.GetText() ?? "";
        const at = cell.GetRow();
        text += row === null ? value : (at === row ? "\t" : "\n") + value;
        row = at;
      });
      return {
        text: text.trim() ? `${sheet}!${address}\n${text}` : "",
        place: { sheet, range: address },
      };
    },
    goTo: ({ sheet, range }) => {
      const where = sheet ? Api.GetSheet(sheet) : Api.GetActiveSheet();
      where?.SetActive();
      where?.GetRange(range)?.Select();
    },
  },
  slides: {
    selected: ({ text, longest, longestQuote }) => {
      if (!text.trim()) return null;
      const slide = Api.GetPresentation().GetCurSlideIndex();
      const line = text.split(/[\r\n\t]/).find((l) => l.trim());
      return {
        text: text.slice(0, longest),
        place: { slide, quote: line.slice(0, longestQuote) },
      };
    },
    goTo: ({ slide, quote }) => {
      const where = Api.GetPresentation().GetSlideByIndex(slide);
      where?.Select();
      if (!where || !quote) return;
      for (const shape of where.GetAllShapes()) {
        const content = shape.GetDocContent();
        for (let p = 0; p < (content?.GetElementsCount() ?? 0); p++) {
          const [found] = content.GetElement(p).Search(quote, true);
          if (found) return void found.Select();
        }
      }
    },
  },
};

/** @param hq gets `selection` and `cursor`, see conversation.js
    @param nameOf from a clientId to the editor's name for that tab */
export function watchPlaces({ kind, engine, hq, nameOf }) {
  const { selected, goTo } = SCRIPTS[kind];
  /** Where the others are, by tab. */
  const others = new Map();
  /** What HQ was told last, so it only hears what is new. */
  let saidSelection = "null";
  let saidCursor = null;
  let cursor = null;
  let timer;

  const sayCursor = () => {
    const at = JSON.stringify({ cursor, ...engine.slide() });
    if (at !== saidCursor) hq.tell("cursor", at);
    saidCursor = at;
  };
  const look = () => {
    if (engine.isBusy()) return soon();
    const now = engine.read(selected, {
      text: kind === "slides" ? engine.selectedText() : "",
      longest: LONGEST,
      longestQuote: LONGEST_QUOTE,
    });
    const text = JSON.stringify(now ?? null);
    if (text !== saidSelection) hq.tell("selection", now ?? null);
    saidSelection = text;
    if (kind === "slides") sayCursor();
  };
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(look, PAUSE_MS);
  };
  for (const moment of ["pointerup", "keyup"])
    engine.frame.addEventListener(moment, soon, true);
  soon();

  return {
    /** The editor says where its person is. */
    here(at) {
      cursor = at;
      sayCursor();
    },
    /** Somebody else's tab said where they are. */
    moved(clientId, where) {
      others.set(clientId, where);
    },
    /** @param place from `selection`, or {person: clientId} */
    goTo(place) {
      const { person } = place;
      if (person) engine.showOther(nameOf(person), others.get(person) ?? {});
      else {
        engine.read(goTo, place);
        engine.endSearch();
      }
      soon();
    },
  };
}
