import * as document from "./document.js";
import * as sheet from "./sheet.js";
import * as slides from "./slides.js";

/* Where the person is in the file and what they have selected, and how to get to a place
   somebody else named: the other end of a comment, a link or a cursor.

   A place is made to be found again days later, after others have typed, sorted and moved
   things, and by somebody who may only look. The editors' own names for things are new
   each time a file is opened, so a place is made of what the file says there. Each kind
   has a file here that makes them and finds them. */

const KINDS = { document, sheet, slides };
/** More would not help anybody who asks an agent about it. */
const LONGEST = 20_000;
/** After the last key or click. Asking all the time would slow down typing. */
const PAUSE_MS = 200;

/** @param hq gets `selection` and `cursor`, see conversation.js
    @param nameOf from a clientId to the editor's name for that tab */
export function watchPlaces({ kind, engine, hq, nameOf }) {
  const { selected, goTo } = KINDS[kind];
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
  const say = () => {
    const now = selected(engine, { longest: LONGEST });
    const text = JSON.stringify(now ?? null);
    if (text !== saidSelection) hq.tell("selection", now ?? null);
    saidSelection = text;
  };
  const look = () => {
    if (engine.isBusy()) return soon();
    say();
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
    /** Tells HQ now what is selected, for whoever is about to use it. */
    say,
    /** The editor says where its person is. */
    here(at) {
      cursor = at;
      sayCursor();
    },
    /** Somebody else's tab said where they are. */
    moved(clientId, where) {
      others.set(clientId, where);
    },
    /** @param place from `selection`, or {person: clientId}
        @returns whether it is still there */
    goTo(place) {
      const { person } = place;
      const isThere = person
        ? engine.showOther(nameOf(person), others.get(person) ?? {}) !== false
        : goTo(engine, place);
      soon();
      return isThere;
    },
  };
}
