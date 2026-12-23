import { lettersOf } from "./sheet/address.js";
import { CHART_STEPS } from "./sheet/charts.js";
import {
  addressOf,
  colorOf,
  fullAddressOf,
  oneOf,
  sheetCalled,
} from "./sheet/inside.js";
import { LINE_STEPS } from "./sheet/lines.js";
import { drawBorder, LOOK_STEPS } from "./sheet/looks.js";
import { RULE_STEPS } from "./sheet/rules.js";
import { SHEET_STEPS } from "./sheet/sheets.js";
import { put, VALUE_STEPS } from "./sheet/values.js";

/* What an agent can do in a spreadsheet, see run.js.

   Next to `run`, each step has `cells`, which names what it will write to, so the editor
   can keep others out of there for that moment. Two people cannot write to one cell at
   once: the editor would show them different numbers. Steps that are about more than
   cells take the whole sheet. `adds` names a sheet that a step makes or renames. */

export { read } from "./sheet/read.js";

export const STEPS = {
  ...VALUE_STEPS,
  ...LOOK_STEPS,
  ...LINE_STEPS,
  ...SHEET_STEPS,
  ...CHART_STEPS,
  ...RULE_STEPS,
};

export const HELPERS = [
  sheetCalled,
  addressOf,
  fullAddressOf,
  colorOf,
  oneOf,
  lettersOf,
  put,
  drawBorder,
];

/** Formulas that came to a mistake, which the person has to know of as well. */
export const finish = () => Grid.mistakes();
/** What the others came to, so that the agent can say it. */
export const last = () => Grid.results();

/** Above this it is quicker to ask for the whole sheet. */
const MOST_PLACES = 40;

/** What to ask for before the steps run. A sheet that an earlier step makes needs
    nothing, since nobody else has it yet, and a renamed one is asked for by the name it
    still has. */
export function placesOf(steps) {
  const before = new Map();
  const nameNow = (name) =>
    before.has(name?.toLowerCase()) ? before.get(name.toLowerCase()) : name;
  const sheets = new Map();
  const others = [];
  for (const step of steps) {
    const { cells, adds } = STEPS[step.do];
    for (const place of cells(step)) {
      if (place.newSheet || place.newName) {
        others.push(place);
        continue;
      }
      const sheet = nameNow(place.sheet);
      if (sheet === null) continue;
      if (!sheets.has(sheet)) sheets.set(sheet, []);
      sheets.get(sheet).push({ ...place, sheet });
    }
    const name = adds?.(step);
    if (name)
      before.set(
        name.toLowerCase(),
        step.do === "changeSheet" ? nameNow(step.sheet) : null,
      );
  }
  return [
    ...others,
    ...[...sheets].flatMap(([sheet, places]) =>
      places.length > MOST_PLACES || places.some(({ whole }) => whole)
        ? [{ sheet, whole: true }]
        : places,
    ),
  ];
}
