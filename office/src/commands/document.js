import * as blocks from "./document/blocks.js";
import * as changes from "./document/changes.js";
import * as finding from "./document/finding.js";
import * as inside from "./document/inside.js";
import * as letters from "./document/letters.js";
import * as lists from "./document/lists.js";
import * as look from "./document/look.js";
import * as marks from "./document/marks.js";
import * as pages from "./document/pages.js";
import * as reading from "./document/read.js";
import * as tables from "./document/tables.js";
import * as texts from "./document/texts.js";

/* What an agent can do in a document, and how it reads one. `run` happens inside the
   editor, which gives it `Api`, the editors' published interface, and the step. It can use
   what is in HELPERS and nothing else, because only the text of a function gets there. It
   says in a sentence what it did, and throws one when it could not: then none of the
   steps count.

   Words that are nowhere are no reason to throw. An agent that fixes twenty mistakes and
   copies one of them wrongly still fixes nineteen, and the person sees which one is
   left. */

export const STEPS = {
  ...texts.TEXTS,
  ...tables.TABLES,
  ...pages.PAGES,
  suggest: {
    // Every step counts, also those before this one, see `begin`.
    run: () => "These are suggestions. Accept or reject them in the document.",
  },
};

/** All of them, so everything in document/ is a function and has to be exported. */
export const HELPERS = [
  blocks,
  changes,
  finding,
  inside,
  letters,
  lists,
  look,
  marks,
  pages,
  reading,
  tables,
  texts,
].flatMap((file) =>
  Object.values(file).filter((part) => typeof part === "function"),
);

export const begin = (shown, steps) => {
  startWith(shown);
  suggestChanges(steps.some((step) => step.do === "suggest"));
};
export const tidy = () => suggestChanges(false);

export const read = () => readDocument();
