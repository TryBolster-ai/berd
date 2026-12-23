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
   the same name on the server. A test compares the two lists. */

const KINDS = { document, sheet, slides };

/** All of a file's steps go into the editor as one script. Each has a second half later,
    when the fonts and pictures it needs have arrived, and two of those would get in each
    other's way. */
function scriptFor(kind, steps) {
  const names = [...new Set(steps.map((step) => step.do))];
  const parts = names.map((name) => `${name}: ${KINDS[kind].STEPS[name].run}`);
  return `function(steps){const run={${parts.join(",")}};return steps.map((step)=>run[step.do](step))}`;
}

/** @returns what to tell the agent about each step */
export async function run({ kind, engine, bridge, canEdit }, steps) {
  if (!canEdit)
    throw new OfficeError("readonly", "This file cannot be changed.");
  const known = KINDS[kind].STEPS;
  for (const step of steps)
    if (!Object.hasOwn(known, step.do))
      throw new Error(`There is no step "${step.do}"`);
  if (kind === "sheet") {
    const cells = steps.flatMap((step) => known[step.do].cells(step));
    await engine.lockCells(cells, bridge.whenRefused);
  }
  return engine.write(scriptFor(kind, steps), steps);
}

/** What the file says, for an agent to read. */
export const readAll = ({ kind, engine }) => engine.read(KINDS[kind].read);
