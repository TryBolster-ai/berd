import { KINDS, line, newId } from "./columns.mjs";
import { addTo, dayOf, isMoment, startOf } from "./dates.mjs";
import { resultText } from "./text.mjs";
import { isEmpty, ME } from "./values.mjs";

/* Which rows a view shows. A filter is
     { id, all: true, of: [...] }      all of them, or any of them with all: false
   and holds rules, or filters again:
     { id, column, is: "contains", value }  */

const EMPTY = ["empty", "filled"];
/** What can be asked of a column, by what it holds. */
export const RULES = {
  text: ["contains", "lacks", "is", "isNot", "starts", "ends", ...EMPTY],
  number: ["is", "isNot", "above", "atLeast", "below", "atMost", ...EMPTY],
  date: ["is", "before", "after", "until", "since", "within", ...EMPTY],
  checkbox: ["is"],
  option: ["is", "isNot", ...EMPTY],
  options: ["contains", "lacks", ...EMPTY],
  people: ["contains", "lacks", ...EMPTY],
  rows: ["contains", "lacks", ...EMPTY],
  files: EMPTY,
  list: ["contains", "lacks", ...EMPTY],
};
/** Days that move along with the calendar. */
export const DAYS = [
  "today",
  "tomorrow",
  "yesterday",
  "weekAgo",
  "weekAhead",
  "monthAgo",
  "monthAhead",
];
export const SPANS = [
  "pastWeek",
  "pastMonth",
  "pastYear",
  "thisWeek",
  "thisMonth",
  "thisYear",
  "nextWeek",
  "nextMonth",
  "nextYear",
];

export const isGroup = (part) => Array.isArray(part?.of);
/** How deep filters can be inside each other. */
export const MAX_DEPTH = 3;
const MAX_RULES = 100;

export function cleanFilter(input, columns, depth = 1) {
  if (!isGroup(input)) return null;
  const of = [];
  for (const part of input.of.slice(0, MAX_RULES)) {
    if (isGroup(part)) {
      const inside = depth < MAX_DEPTH && cleanFilter(part, columns, depth + 1);
      if (inside) of.push(inside);
    } else if (columns.some((c) => c.id === part?.column))
      of.push({
        id: line(part.id, 40) || newId(),
        column: part.column,
        is: line(part.is, 20),
        value: cleanAsked(part.value),
      });
  }
  if (of.length === 0 && depth > 1) return null;
  return of.length
    ? { id: line(input.id, 40) || newId(), all: input.all !== false, of }
    : null;
}
const cleanAsked = (value) => {
  if (Array.isArray(value))
    return value.filter((v) => typeof v === "string").slice(0, 200);
  if (typeof value === "string") return value.slice(0, 1_000);
  return typeof value === "number" || typeof value === "boolean" ? value : null;
};

/** The day a rule means. */
export function dayAsked(value, today) {
  const [n, unit] = {
    today: [0, "days"],
    tomorrow: [1, "days"],
    yesterday: [-1, "days"],
    weekAgo: [-1, "weeks"],
    weekAhead: [1, "weeks"],
    monthAgo: [-1, "months"],
    monthAhead: [1, "months"],
  }[value] ?? [null];
  if (n !== null) return addTo(today, n, unit);
  return isMoment(value) ? dayOf(value) : null;
}

/** From the first to the last day of "thisMonth" and the like. */
export function spanAsked(value, today, weekStart = 1) {
  const m = /^(past|this|next)(Week|Month|Year)$/.exec(value ?? "");
  if (!m) return null;
  const unit = m[2].toLowerCase();
  if (m[1] === "past") return [addTo(today, -1, `${unit}s`), today];
  if (m[1] === "next") return [today, addTo(today, 1, `${unit}s`)];
  const from = startOf(today, unit, weekStart);
  return [from, addTo(addTo(from, 1, `${unit}s`), -1, "days")];
}

const asked = (value) =>
  Array.isArray(value) ? value : isEmpty(value) ? [] : [value];

/** Whether a rule says enough to go by. One that is still being written hides
    nothing. */
export const isComplete = (rule) =>
  EMPTY.includes(rule.is) ||
  typeof rule.value === "boolean" ||
  !isEmpty(rule.value);

/** What a rule compares with, by what the column holds. */
const COMPARES = {
  number: (v) => typeof v === "number",
  date: (v) => typeof v === "string",
  checkbox: (v) => typeof v === "boolean",
  option: Array.isArray,
  options: Array.isArray,
  people: Array.isArray,
  rows: Array.isArray,
};

/** Whether a rule can be asked of a column that holds this. A column can get another
    type after a rule about it was made. That rule then hides nothing, and works again
    when the column goes back. */
export const isAbout = (rule, kind) =>
  RULES[kind]?.includes(rule.is) &&
  (EMPTY.includes(rule.is) ||
    (COMPARES[kind]?.(rule.value) ??
      ["string", "number"].includes(typeof rule.value)));

/**
 * @param about `me` who is looking, `today` as a day and `weekStart`
 * @returns a function that tells whether a row fits
 */
export function filterRows(
  filter,
  world,
  databaseId,
  { me, today, weekStart },
) {
  const columns = world.databases.get(databaseId)?.columns ?? [];
  const rule = (part) => {
    const column = columns.find((c) => c.id === part.column);
    if (!column || !isComplete(part)) return null;
    const kind = world.kindOf(databaseId, column);
    if (!isAbout(part, kind)) return null;
    const test = TESTS[kind](part, {
      column,
      world,
      me,
      today,
      weekStart,
    });
    return (row) => {
      const value = world.value(row, column);
      if (value?.problem) return false;
      if (part.is === "empty") return isEmpty(value);
      if (part.is === "filled") return !isEmpty(value);
      return test(value);
    };
  };
  const group = (part) => {
    const tests = part.of
      .map((p) => (isGroup(p) ? group(p) : rule(p)))
      .filter(Boolean);
    if (tests.length === 0) return null;
    return part.all
      ? (row) => tests.every((t) => t(row))
      : (row) => tests.some((t) => t(row));
  };
  return (filter && group(filter)) ?? (() => true);
}
const small = (text) => String(text ?? "").toLowerCase();
const some = (part, me) => {
  const wanted = new Set(asked(part.value).map((v) => (v === ME ? me : v)));
  return (value) => {
    const has = (value ?? []).some((v) => wanted.has(v));
    return part.is === "lacks" ? !has : has;
  };
};

const TESTS = {
  text(part, { world }) {
    const wanted = small(part.value).trim();
    const say = (v) => small(resultText(v, world.names)).trim();
    return {
      is: (v) => say(v) === wanted,
      isNot: (v) => say(v) !== wanted,
      contains: (v) => say(v).includes(wanted),
      lacks: (v) => !say(v).includes(wanted),
      starts: (v) => say(v).startsWith(wanted),
      ends: (v) => say(v).endsWith(wanted),
    }[part.is];
  },
  list: (part, about) => TESTS.text(part, about),
  number(part) {
    const n = part.value;
    const has = (test) => (v) => typeof v === "number" && test(v);
    return {
      is: has((v) => v === n),
      isNot: (v) => v !== n,
      above: has((v) => v > n),
      atLeast: has((v) => v >= n),
      below: has((v) => v < n),
      atMost: has((v) => v <= n),
    }[part.is];
  },
  checkbox: (part) => (v) => (v === true) === (part.value === true),
  option(part, { column }) {
    // "group:done" is every status that counts as done.
    const wanted = new Set(
      asked(part.value).flatMap((v) =>
        v.startsWith("group:")
          ? (column.options ?? [])
              .filter((o) => `group:${o.group}` === v)
              .map((o) => o.id)
          : [v],
      ),
    );
    return (v) => wanted.has(v) === (part.is !== "isNot");
  },
  options: (part) => some(part),
  people: (part, { me }) => some(part, me),
  rows: (part) => some(part),
  files: () => () => true,
  date(part, { today, weekStart }) {
    const [from, to] =
      (part.is === "within" && spanAsked(part.value, today, weekStart)) || [];
    const day = dayAsked(part.value, today);
    if (part.is === "within" ? !from : !day) return () => true;
    const ends = (test) => (v) =>
      Boolean(v?.start) && test(dayOf(v.start), dayOf(v.end ?? v.start));
    return {
      is: ends((a, b) => a <= day && b >= day),
      before: ends((a) => a < day),
      after: ends((_, b) => b > day),
      until: ends((a) => a <= day),
      since: ends((_, b) => b >= day),
      within: ends((a, b) => a <= to && b >= from),
    }[part.is];
  },
};

/**
 * What a new row needs so that the view it was made in shows it. Of filters where any
 * rule will do, it fits the first.
 */
export function valuesToFit(filter, columns, { me, today }) {
  const out = {};
  const visit = (part) => {
    if (isGroup(part)) {
      for (const p of part.all ? part.of : part.of.slice(0, 1)) visit(p);
      return;
    }
    const column = columns.find((c) => c.id === part.column);
    if (!column || !isComplete(part) || out[column.id] !== undefined) return;
    if (!isAbout(part, KINDS[column.type])) return;
    const value = fitting(part, column, { me, today });
    if (value !== null) out[column.id] = value;
  };
  if (filter) visit(filter);
  return out;
}

function fitting(part, column, { me, today }) {
  const [first] = asked(part.value);
  const yes = ["is", "contains", "starts", "ends"].includes(part.is);
  switch (column.type) {
    case "title":
    case "text":
    case "link":
    case "email":
    case "phone":
      return yes ? String(part.value) : null;
    case "number":
      return ["is", "atLeast", "atMost"].includes(part.is)
        ? Number(part.value)
        : null;
    case "checkbox":
      return part.value === true ? true : null;
    case "select":
    case "status": {
      if (part.is !== "is") return null;
      if (!first.startsWith("group:")) return first;
      return (
        column.options.find((o) => `group:${o.group}` === first)?.id ?? null
      );
    }
    case "multi":
    case "relation":
      return yes ? [first] : null;
    case "person":
      return yes ? [first === ME ? me : first] : null;
    case "date": {
      if (part.is === "within")
        return spanAsked(part.value, today) && { start: today };
      const day = dayAsked(part.value, today);
      if (!day) return null;
      const n = { before: -1, after: 1 }[part.is] ?? 0;
      return { start: addTo(day, n, "days") };
    }
    default:
      return null;
  }
}
