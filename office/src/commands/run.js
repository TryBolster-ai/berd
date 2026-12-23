import { OfficeError } from "../conversation.js";
import * as document from "./document.js";
import * as sheet from "./sheet.js";
import * as slides from "./slides.js";

/* Carries out what an agent decided in the open file.

   The agent picks steps from a fixed list and fills them in. HQ's server checks them
   against the same list, in server/files/agent/steps/. No text from an agent ever runs
   as code: the scripts below are the ones in this folder, and what the agent wrote only
   gets into them as a value.

   To add a step, write it in the file for its kind here and describe it in the file with
   the same name on the server. A test compares the two lists.

   What several steps need goes into functions that a kind lists in `HELPERS`. Only the
   text of a script gets into the editor, so theirs goes in front of it. A kind can also
   have a `begin`, which gets what `read` left for the steps, and a `finish`. They run
   before the first step and after the last one. What `finish` returns stands in front of
   what the steps say, because people only see the first lines. What only helps the agent
   comes from `last` and stands behind them. `tidy` runs at the very end, also when a step failed: undo takes back changes to the file, but not what was
   switched in the editor. */

const KINDS = { document, sheet, slides };

/** What stood behind the numbers that the agent saw, in a form of the kind's own. `read`
    gives it as `{text, shown}`, and every step gets it as its second argument. So "4" is
    the paragraph that was number 4 when the agent read the file, also when somebody has
    written above it since. A frame has one file, so there is one of these. */
let shown = null;

/** @param script the text of a function
    @returns the text of one that has the kind's helpers around it */
const withHelpers = (kind, script) =>
  `function(what){${(KINDS[kind].HELPERS ?? []).join("\n")}\nreturn (${script})(what)}`;

/** All of a file's steps go into the editor as one script. Each has a second half later,
    when the fonts and pictures it needs have arrived, and two of those would get in each
    other's way. */
function scriptFor(kind, steps) {
  const names = [...new Set(steps.map((step) => step.do))];
  const parts = names.map((name) => `${name}: ${KINDS[kind].STEPS[name].run}`);
  const nothing = () => {};
  const {
    begin = nothing,
    finish = nothing,
    last = nothing,
    tidy = nothing,
  } = KINDS[kind];
  return withHelpers(
    kind,
    `function({steps,shown}){const run={${parts.join(",")}};try{(${begin})(shown,steps);const said=steps.map((step)=>run[step.do](step,shown));return [...((${finish})()??[]),...said,...((${last})()??[])]}finally{(${tidy})()}}`,
  );
}

/** Puts the pictures for these steps where the others in the file are.
    @returns the steps with {url, width, height} for every `picture` */
const withPictures = (pictures, steps) =>
  Promise.all(
    steps.map(async (step) => {
      if (!step.picture) return step;
      const { url } = await pictures.insert(step.picture);
      const image = Object.assign(new Image(), { src: url });
      await image.decode();
      const { naturalWidth: width, naturalHeight: height } = image;
      return { ...step, picture: { url, width, height } };
    }),
  );

/** @returns what to tell the agent about each step */
export async function run({ kind, engine, pictures, canEdit }, steps) {
  if (!canEdit)
    throw new OfficeError("readonly", "This file cannot be changed.");
  const known = KINDS[kind].STEPS;
  for (const step of steps)
    if (!Object.hasOwn(known, step.do))
      throw new Error(`There is no step "${step.do}"`);
  if (kind === "sheet") await engine.lockCells(sheet.placesOf(steps));
  return engine.write(scriptFor(kind, steps), {
    steps: await withPictures(pictures, steps),
    shown,
  });
}

/** What the file says, for an agent to read. */
export function readAll({ kind, engine }) {
  const said = engine.read(withHelpers(kind, KINDS[kind].read));
  if (typeof said === "string") return said;
  shown = said.shown;
  return said.text;
}
