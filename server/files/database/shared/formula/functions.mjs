import { asDate } from "../dates.mjs";
import { readNumber } from "../numbers.mjs";
import { DATE_FUNCTIONS } from "./dateFunctions.mjs";
import { FormulaError } from "./read.mjs";
import {
  asList,
  asNumber,
  isDate,
  isNothing,
  long,
  MAX_LENGTH,
  numbers,
} from "./values.mjs";

/* What a formula can call. The names are Notion's. Text is compared letter by letter
   and never as a pattern, because one bad pattern can keep a computer busy for
   minutes.

   Each has how many values it takes, what comes out of it, and an example that the
   editor shows. `run` gets the values, already worked out. */

const middle = (list) => {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const at = sorted.length / 2;
  return sorted.length % 2
    ? sorted[Math.floor(at)]
    : (sorted[at - 1] + sorted[at]) / 2;
};
const rounded = (n, digits) => {
  const by = 10 ** Math.min(12, Math.max(-12, Math.trunc(digits)));
  // 1.005 is a little less than 1.005 for a computer.
  return (
    Math.round((n + Math.sign(n) * Number.EPSILON * Math.abs(n)) * by) / by
  );
};
const math = (run) => ({
  takes: [1, 1],
  gives: "number",
  run: (_, v) => run(asNumber(v)),
});
const sided = (run) => ({
  takes: [2, 2],
  gives: "number",
  run: (_, a, b) => run(asNumber(a), asNumber(b)),
});
const many = (run) => ({
  takes: [1, 200],
  gives: "number",
  run: (_, ...v) => run(numbers(v)),
});
const text = (takes, run, gives = "text") => ({
  takes,
  gives,
  run: (c, ...v) =>
    run(...v.map((x) => (typeof x === "number" ? x : c.text(x)))),
});

export const FUNCTIONS = {
  ...DATE_FUNCTIONS,

  length: {
    takes: [1, 1],
    gives: "number",
    run: (c, v) => (Array.isArray(v) ? v.length : [...c.text(v)].length),
    example: 'length(prop("Name"))',
  },
  empty: {
    takes: [0, 1],
    gives: "checkbox",
    run: (_, v) => isNothing(v),
    example: 'empty(prop("Due"))',
  },
  not: { takes: [1, 1], gives: "checkbox", run: (_, v) => isNothing(v) },
  equal: { takes: [2, 2], gives: "checkbox", run: (c, a, b) => c.same(a, b) },
  unequal: {
    takes: [2, 2],
    gives: "checkbox",
    run: (c, a, b) => !c.same(a, b),
  },

  contains: {
    ...text([2, 2], (a, b) => String(a).includes(String(b)), "checkbox"),
    example: 'contains(prop("Name"), "Draft")',
  },
  test: text([2, 2], (a, b) => String(a).includes(String(b)), "checkbox"),
  substring: {
    ...text([2, 3], (t, from, to) => String(t).slice(asNumber(from), to)),
    example: 'substring(prop("Name"), 0, 3)',
  },
  replace: text([3, 3], (t, a, b) =>
    String(t).replace(String(a), () => String(b)),
  ),
  replaceAll: {
    ...text([3, 3], (t, a, b) =>
      long(a === "" ? String(t) : String(t).split(String(a)).join(String(b))),
    ),
    example: 'replaceAll(prop("Name"), "-", " ")',
  },
  lower: text([1, 1], (t) => String(t).toLowerCase()),
  upper: {
    ...text([1, 1], (t) => String(t).toUpperCase()),
    example: 'upper(prop("Name"))',
  },
  trim: text([1, 1], (t) => String(t).trim()),
  repeat: text([2, 2], (t, n) => {
    const times = Math.max(0, Math.trunc(asNumber(n)));
    if (String(t).length * times > MAX_LENGTH)
      throw new FormulaError("This gives too much text");
    return String(t).repeat(times);
  }),
  padStart: text([3, 3], (t, n, w) =>
    String(t).padStart(Math.min(1_000, asNumber(n)), String(w)),
  ),
  padEnd: text([3, 3], (t, n, w) =>
    String(t).padEnd(Math.min(1_000, asNumber(n)), String(w)),
  ),
  format: {
    takes: [1, 1],
    gives: "text",
    run: (c, v) => c.text(v),
    example: 'format(prop("Price"))',
  },
  toNumber: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) =>
      isDate(v)
        ? asDate(v.start).getTime()
        : typeof v === "string"
          ? readNumber(v)
          : asNumber(v),
  },
  // Looks that HQ does not have. What they are put on stays.
  style: { takes: [1, 20], gives: "same", run: (_, v) => v },
  unstyle: { takes: [1, 20], gives: "same", run: (_, v) => v },
  link: { takes: [2, 2], gives: "text", run: (c, v) => c.text(v) },
  name: { takes: [1, 1], gives: "text", run: (c, v) => c.text(v) },

  add: sided((a, b) => a + b),
  subtract: sided((a, b) => a - b),
  multiply: sided((a, b) => a * b),
  divide: { takes: [2, 2], gives: "number", run: (c, a, b) => c.divide(a, b) },
  mod: sided((a, b) => (b === 0 ? null : a % b)),
  pow: sided((a, b) => a ** b),
  min: many((n) => (n.length ? Math.min(...n) : null)),
  max: many((n) => (n.length ? Math.max(...n) : null)),
  sum: {
    ...many((n) => n.reduce((a, b) => a + b, 0)),
    example: 'sum(prop("Tasks").map(current.prop("Hours")))',
  },
  mean: many((n) =>
    n.length ? n.reduce((a, b) => a + b, 0) / n.length : null,
  ),
  median: many(middle),
  round: {
    takes: [1, 2],
    gives: "number",
    run: (_, v, digits) => rounded(asNumber(v), asNumber(digits)),
    example: 'round(prop("Price") * 1.2, 2)',
  },
  abs: math(Math.abs),
  ceil: math(Math.ceil),
  floor: math(Math.floor),
  sqrt: math(Math.sqrt),
  cbrt: math(Math.cbrt),
  exp: math(Math.exp),
  ln: math(Math.log),
  log10: math(Math.log10),
  log2: math(Math.log2),
  sign: math(Math.sign),
  pi: { takes: [0, 0], gives: "number", run: () => Math.PI },
  e: { takes: [0, 0], gives: "number", run: () => Math.E },

  at: {
    takes: [2, 2],
    gives: "any",
    run: (_, l, i) => asList(l)[asNumber(i)] ?? null,
  },
  first: { takes: [1, 1], gives: "any", run: (_, l) => asList(l)[0] ?? null },
  last: {
    takes: [1, 1],
    gives: "any",
    run: (_, l) => asList(l).at(-1) ?? null,
  },
  slice: {
    takes: [2, 3],
    gives: "list",
    run: (_, l, a, b) =>
      asList(l).slice(asNumber(a), b === undefined ? undefined : asNumber(b)),
  },
  concat: {
    takes: [1, 200],
    gives: "list",
    run: (_, ...l) => l.flatMap(asList),
  },
  sort: {
    takes: [1, 1],
    gives: "list",
    run: (c, l) => [...asList(l)].sort(c.compare),
  },
  reverse: {
    takes: [1, 1],
    gives: "list",
    run: (_, l) => [...asList(l)].reverse(),
  },
  join: {
    takes: [2, 2],
    gives: "text",
    run: (c, l, by) => long(asList(l).map(c.text).join(c.text(by))),
    example: 'join(prop("Tags"), " and ")',
  },
  split: {
    takes: [2, 2],
    gives: "list",
    run: (c, t, by) => c.text(t).split(c.text(by)).slice(0, 10_000),
  },
  unique: {
    takes: [1, 1],
    gives: "list",
    run: (c, l) => {
      const out = new Map();
      for (const v of asList(l)) if (!out.has(c.text(v))) out.set(c.text(v), v);
      return [...out.values()];
    },
  },
  includes: {
    takes: [2, 2],
    gives: "checkbox",
    run: (c, l, v) => asList(l).some((x) => c.same(x, v)),
    example: 'includes(prop("Tags"), "Urgent")',
  },
  flat: { takes: [1, 1], gives: "list", run: (_, l) => asList(l).flat() },
};

/** Work out only what they need: the side of an "if" that counts, or the same thing
    for each of a list. See run.mjs. */
export const SPECIAL = {
  if: {
    takes: [3, 3],
    gives: "branch",
    example: 'if(prop("Done"), "Yes", "No")',
  },
  ifs: {
    takes: [3, 200],
    gives: "branch",
    example:
      'ifs(prop("Price") > 100, "High", prop("Price") > 10, "Medium", "Low")',
  },
  and: { takes: [1, 200], gives: "checkbox" },
  or: { takes: [1, 200], gives: "checkbox" },
  let: {
    takes: [3, 3],
    gives: "any",
    example: 'let(total, prop("Price") * 2, total + 1)',
  },
  lets: { takes: [3, 201], gives: "any" },
  map: {
    takes: [2, 2],
    gives: "list",
    example: 'prop("Tasks").map(current.prop("Hours"))',
  },
  filter: {
    takes: [2, 2],
    gives: "list",
    example: 'prop("Tasks").filter(current.prop("Done"))',
  },
  find: { takes: [2, 2], gives: "any" },
  findIndex: { takes: [2, 2], gives: "number" },
  some: { takes: [2, 2], gives: "checkbox" },
  every: { takes: [2, 2], gives: "checkbox" },
  count: { takes: [1, 2], gives: "number" },
};
