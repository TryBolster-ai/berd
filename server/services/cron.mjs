/* When a schedule runs, for routines, workflows and mods. One reading of the text
   decides both, so that what is accepted is also what runs. A part HQ could not
   read used to be skipped in silence, and the schedule never ran. */

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const DAYS = "sun mon tue wed thu fri sat".split(" ");
const FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of the month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12, words: MONTHS, firstWord: 1 },
  // 7 is Sunday as well.
  { name: "day of the week", min: 0, max: 7, words: DAYS, firstWord: 0 },
];
const LONGEST = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function readField(text, { name, min, max, words = [], firstWord = 0 }) {
  const wrong = (part) => {
    throw new Error(`"${part}" cannot be the ${name}`);
  };
  const number = (part, whole) => {
    const word = words.indexOf(part.toLowerCase());
    if (word >= 0) return word + firstWord;
    const n = /^\d{1,2}$/.test(part) ? Number(part) : -1;
    return n >= min && n <= max ? n : wrong(whole);
  };
  const values = new Set();
  for (const part of text.split(",")) {
    const [range, step = "1", ...more] = part.split("/");
    if (more.length || !/^\d{1,2}$/.test(step) || Number(step) === 0)
      wrong(part);
    const ends = range === "*" ? [min, max] : range.split("-");
    if (ends.length > 2) wrong(part);
    const from = range === "*" ? min : number(ends[0], part);
    // "5/10" starts at 5 and goes on, as cron itself reads it.
    const to =
      range === "*" || (ends.length === 1 && part.includes("/"))
        ? max
        : number(ends.at(-1), part);
    if (to < from) wrong(part);
    for (let n = from; n <= to; n += Number(step)) values.add(n);
  }
  return values;
}

/**
 * Reads the five fields `minute hour day month weekday`: numbers, `*`, ranges,
 * lists, steps, and names like `mon` and `jan`. Throws what is wrong, in words.
 *
 * When both a day and a weekday are named, both have to fit. Unix cron runs when
 * either does, but HQ has always asked for both.
 *
 * Steps count from the first value, so every second day is the 1st, 3rd, 5th.
 * They used to count from zero, and came out a day or a month off.
 */
export function readCron(text) {
  const parts = String(text ?? "")
    .trim()
    .split(/\s+/);
  if (parts.length !== FIELDS.length)
    throw new Error('Use five fields, like "0 9 * * 1-5"');
  const [minutes, hours, days, months, weekdays] = FIELDS.map((field, i) =>
    readField(parts[i], field),
  );
  if (weekdays.has(7)) weekdays.add(0);
  if (![...months].some((m) => [...days].some((d) => d <= LONGEST[m - 1])))
    throw new Error("No month has that day, so it would never run");
  return {
    minutes: [...minutes].sort((a, b) => a - b),
    /** Whether it runs in this minute, by the clock `date` shows. */
    matches: (date) =>
      minutes.has(date.getMinutes()) &&
      hours.has(date.getHours()) &&
      days.has(date.getDate()) &&
      months.has(date.getMonth() + 1) &&
      weekdays.has(date.getDay()),
  };
}

/** Whether a schedule runs in this minute. One HQ cannot read never does. */
export function matchesCron(text, date = new Date()) {
  try {
    return readCron(text).matches(date);
  } catch {
    return false;
  }
}

/** What is wrong with a schedule, or null. */
export function cronProblem(text) {
  try {
    readCron(text);
    return null;
  } catch (err) {
    return `"${text}" is not a schedule HQ can run. ${err.message}`;
  }
}
