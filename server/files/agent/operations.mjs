import { FileError } from "../errors.mjs";
import { PDF_STEPS } from "../pdf/steps.mjs";
import { DATABASE_STEPS } from "./steps/database.mjs";
import { DOCUMENT_STEPS } from "./steps/document.mjs";
import { SHEET_STEPS } from "./steps/sheet.mjs";
import { SLIDES_STEPS } from "./steps/slides.mjs";

/* What an agent can do in files that are changed step by step. Each kind has a fixed
   list of steps. The model never writes code that runs: it fills in these, they are
   checked here, and then the editor in the browser carries them out. Only databases are
   changed by HQ itself, whether someone has them open or not. */

const TYPES = {
  text: (v) => typeof v === "string",
  number: (v) => Number.isFinite(v),
  yes: (v) => typeof v === "boolean",
  list: (v) => Array.isArray(v),
  values: (v) => v !== null && typeof v === "object" && !Array.isArray(v),
};

/** `{ kind: { step: { help, fields: { name: { type, help, optional } }, check } } }`.
    `check` gets a step whose fields have the right types, and returns what is wrong with
    it in words, if anything. The model then tries again. `countsAtOnce` is for steps
    that no editor can show as a suggestion, or a function that says so of one step. */
export const STEPS = {
  document: DOCUMENT_STEPS,
  sheet: SHEET_STEPS,
  slides: SLIDES_STEPS,
  pdf: PDF_STEPS,
  database: DATABASE_STEPS,
};

const SUGGEST = "suggest";

/** Whether changes to this kind of file can be proposed, to accept or reject. */
export const canSuggest = (kind) =>
  kind === "page" || Object.hasOwn(STEPS[kind] ?? {}, SUGGEST);

/** The same steps as suggestions. Someone who asked for that with the button gets it, also
    when the model forgets to say so. */
export const asSuggestions = (list) =>
  list.some((step) => step?.do === SUGGEST) ? list : [...list, { do: SUGGEST }];

/** The list of steps for a kind, in words for the model.
    @param suggests leaves out what cannot be a suggestion, and the step that makes the
      others that, which goes without saying then */
export const guideFor = (kind, suggests = false) =>
  Object.entries(STEPS[kind] ?? {})
    .filter(
      ([step, { countsAtOnce }]) =>
        !suggests || (countsAtOnce !== true && step !== SUGGEST),
    )
    .map(([step, { help, fields }]) => {
      const shape = Object.entries(fields)
        .map(([name, f]) => `"${name}"${f.optional ? "?" : ""}: ${f.help}`)
        .join(", ");
      return `- {"do": "${step}", ${shape}} ${help}`;
    })
    .join("\n");

export const hasSteps = (kind) => Object.keys(STEPS[kind] ?? {}).length > 0;

const countsAtOnce = ({ countsAtOnce: does = false }, step) =>
  typeof does === "function" ? does(step) : does;

const MAX_STEPS = 500;

export function checkOperations(kind, list) {
  if (list.length > MAX_STEPS)
    throw new FileError(`Use at most ${MAX_STEPS} steps`);
  const suggests = list.some((step) => step?.do === SUGGEST);
  return list.map((step, i) => {
    const spec = STEPS[kind]?.[step?.do];
    if (!spec)
      throw new FileError(`Step ${i + 1}: there is no step "${step?.do}"`);
    const clean = { do: step.do };
    for (const [name, field] of Object.entries(spec.fields)) {
      if (step[name] === undefined || step[name] === null) {
        if (field.optional) continue;
        throw new FileError(`Step ${i + 1}: "${step.do}" needs "${name}"`);
      }
      if (![field.type].flat().some((t) => TYPES[t](step[name])))
        throw new FileError(`Step ${i + 1}: "${name}" should be ${field.help}`);
      clean[name] = step[name];
    }
    const wrong = spec.check?.(clean);
    if (wrong) throw new FileError(`Step ${i + 1}: ${wrong}`);
    if (suggests && countsAtOnce(spec, clean))
      throw new FileError(
        `Step ${i + 1}: this "${step.do}" cannot be a suggestion, it would count at once. Leave it out and say in the reply what you would change`,
      );
    return clean;
  });
}
