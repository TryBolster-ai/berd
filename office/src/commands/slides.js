import * as arrange from "./slides/arrange.js";
import * as inside from "./slides/inside.js";
import * as look from "./slides/look.js";
import * as names from "./slides/names.js";
import * as numbers from "./slides/numbers.js";
import * as reading from "./slides/read.js";
import * as replacing from "./slides/replaceText.js";
import * as room from "./slides/room.js";
import * as texts from "./slides/texts.js";
import * as things from "./slides/things.js";
import * as whole from "./slides/whole.js";

/* What an agent can do in slides, see document.js. The steps are in slides/: those about
   slides as a whole and those about what is on one.

   They are made so that the result looks like a person with some taste made it. New
   slides use the layouts of the deck and never loose text boxes. Text takes over the
   look of what was there and gets smaller before it runs over the edge. When there is more
   than anybody can read it still goes in, and `finish` says so. Charts, tables and
   pictures go into the place that a layout has for them, or where there is room. */

export const STEPS = {
  ...whole.WHOLE,
  ...things.THINGS,
  replaceText: {
    run: ({ find, replace, slides }) => {
      const count = replaceOnSlides(find, replace, slides);
      if (count === 0) throw new Error(`No slide says "${find}"`);
      return `Replaced "${find}" ${count} time${count === 1 ? "" : "s"}.`;
    },
  },
};

/** All of them, so everything in slides/ is a function and has to be exported. */
export const HELPERS = [
  arrange,
  inside,
  look,
  names,
  numbers,
  reading,
  replacing,
  room,
  texts,
  things,
  whole,
].flatMap((file) =>
  Object.values(file).filter((part) => typeof part === "function"),
);

/** Slides count as the agent saw them, also when somebody added one since then. */
export const begin = (shown) => startWith(shown);
export const finish = () => {
  dropEmptyPlaces();
  openFirst();
  return whatIsFull();
};

export const read = () => readDeck();
