/* Dates in databases. A day is "2026-12-24" and means that day wherever someone is. A
   time is kept in UTC, "2026-12-24T14:30:00.000Z", and shown in each person's own time.
   A value is { start } or { start, end }, both days or both times. */

/** In a template, the day it is used. HQ fills that in when it is, see `fillIn`. Before
    that it counts as the day it is now, so that a board or a calendar in a template
    works like any other. */
export const TODAY = "today";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_DAY = 86_400_000;
const two = (n) => String(n).padStart(2, "0");

export const isDay = (text) =>
  DAY.test(text ?? "") && dayText(asDate(text)) === text;
export const isTime = (text) =>
  typeof text === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(text) &&
  !Number.isNaN(Date.parse(text));
export const isMoment = (text) => isDay(text) || isTime(text);

/** The day a Date falls on here. */
export const dayText = (date) =>
  `${String(date.getFullYear()).padStart(4, "0")}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** A day starts at midnight here, not in London. */
export function asDate(text) {
  if (text === TODAY) return asDate(dayText(new Date()));
  if (!DAY.test(text)) return new Date(text);
  const [y, m, d] = text.split("-").map(Number);
  const date = new Date(2000, m - 1, d);
  date.setFullYear(y, m - 1, d);
  return date;
}
export const dayOf = (text) => (isDay(text) ? text : dayText(asDate(text)));
export const msOf = (text) => asDate(text).getTime();
/** In the same form as `like`: a day stays a day. */
const written = (date, like) =>
  isDay(like) || like === TODAY ? dayText(date) : date.toISOString();

const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();

/** The 31st of a month plus one month is the last day of the next. */
export function addTo(text, n, unit) {
  const date = asDate(text);
  const count = Math.trunc(Number(n) || 0);
  const months = { years: 12, quarters: 3, months: 1 }[unit];
  if (months) {
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + count * months);
    date.setDate(Math.min(day, daysIn(date.getFullYear(), date.getMonth())));
  } else if (unit === "weeks") date.setDate(date.getDate() + count * 7);
  else if (unit === "days") date.setDate(date.getDate() + count);
  else {
    const ms = { hours: 3_600_000, minutes: 60_000 }[unit] ?? 0;
    date.setTime(date.getTime() + count * ms);
    return ms && isDay(text) ? date.toISOString() : written(date, text);
  }
  return written(date, text);
}
export const addDays = (day, n) => addTo(day, n, "days");

/** Whole days from one to the other, also over a change of the clock. */
export const daysBetween = (from, to) => {
  const utc = (text) => {
    const d = asDate(dayOf(text));
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((utc(to) - utc(from)) / MS_DAY);
};

/** How many whole units lie between two moments, as people count birthdays. */
export function between(from, to, unit) {
  const a = asDate(from);
  const b = asDate(to);
  const months = { years: 12, quarters: 3, months: 1 }[unit];
  if (months) {
    let n =
      (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
    const back = asDate(addTo(b.toISOString(), -n, "months"));
    if (n > 0 && back < a) n -= 1;
    if (n < 0 && back > a) n += 1;
    return Math.trunc(n / months);
  }
  if (unit === "days" || unit === "weeks") {
    // Something due the day after tomorrow is two days away at any hour.
    const days =
      isDay(from) || isDay(to)
        ? daysBetween(dayOf(from), dayOf(to))
        : (b.getTime() - a.getTime()) / MS_DAY;
    return Math.trunc(unit === "weeks" ? days / 7 : days);
  }
  return Math.trunc(
    (b.getTime() - a.getTime()) / (unit === "hours" ? 3_600_000 : 60_000),
  );
}

/** @param weekStart 0 for Sunday, 1 for Monday */
export function startOf(day, unit, weekStart = 1) {
  const date = asDate(dayOf(day));
  if (unit === "week")
    date.setDate(date.getDate() - ((date.getDay() - weekStart + 7) % 7));
  if (unit === "month") date.setDate(1);
  if (unit === "quarter") date.setMonth(Math.floor(date.getMonth() / 3) * 3, 1);
  if (unit === "year") date.setMonth(0, 1);
  return dayText(date);
}

/** A date value that can be kept, or null. Turns it round when it ends before it
    starts. */
export function cleanDate(value) {
  const { start, end } = value ?? {};
  if (!isMoment(start)) return null;
  const tidy = (text) => (isDay(text) ? text : new Date(text).toISOString());
  const from = tidy(start);
  if (!isMoment(end) || isDay(end) !== isDay(start)) return { start: from };
  const to = tidy(end);
  if (to === from) return { start: from };
  return to < from ? { start: to, end: from } : { start: from, end: to };
}

/** Moves both ends, so something that takes three days still does. */
export const shiftDate = (value, days) => ({
  start: addDays(value.start, days),
  ...(value.end && { end: addDays(value.end, days) }),
});

/* Reading dates as people write them. */

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const WEEKDAYS = "sun mon tue wed thu fri sat".split(" ");
const monthOf = (word) => MONTHS.indexOf(word.slice(0, 3).toLowerCase());

const fullYear = (text) =>
  text.length > 2
    ? Number(text)
    : Number(text) + (Number(text) < 70 ? 2_000 : 1_900);
const day = (y, m, d) => {
  const text = `${String(y).padStart(4, "0")}-${two(m)}-${two(d)}`;
  return isDay(text) ? text : null;
};

/** What the first number of "3/4/2026" is, judged by all dates of a column together.
    `otherwise` when none of them says. */
export function guessDayFirst(texts, otherwise = false) {
  for (const text of texts) {
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}\b/.exec(text ?? "");
    if (!m) continue;
    if (Number(m[1]) > 12) return true;
    if (Number(m[2]) > 12) return false;
  }
  return otherwise;
}

function readDay(text, { dayFirst, today }) {
  const word = text.toLowerCase().trim();
  const near = { today: 0, tomorrow: 1, yesterday: -1 }[word];
  if (near !== undefined) return addDays(today, near);
  const weekday = WEEKDAYS.findIndex((d) =>
    new RegExp(`^(next )?${d}[a-z]*$`).test(word),
  );
  if (weekday >= 0) {
    const ahead = (weekday - asDate(today).getDay() + 7) % 7 || 7;
    return addDays(today, ahead);
  }
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(word);
  if (m) return day(m[1], m[2], m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(word);
  if (m) {
    const y = m[3] ? fullYear(m[3]) : asDate(today).getFullYear();
    // "24.12." is written with the day first everywhere.
    const first = dayFirst || word.includes(".") || Number(m[1]) > 12;
    return first ? day(y, m[2], m[1]) : day(y, m[1], m[2]);
  }
  m =
    /^(?:[a-z]+,? )?([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/.exec(
      word,
    );
  if (m && monthOf(m[1]) >= 0)
    return day(m[3] ?? asDate(today).getFullYear(), monthOf(m[1]) + 1, m[2]);
  m =
    /^(?:[a-z]+,? )?(\d{1,2})(?:st|nd|rd|th)?\.? ([a-z]{3,9})\.?(?:,? (\d{4}))?$/.exec(
      word,
    );
  if (m && monthOf(m[2]) >= 0)
    return day(m[3] ?? asDate(today).getFullYear(), monthOf(m[2]) + 1, m[1]);
  return null;
}

/** @returns [hours, minutes] or null */
export function readClock(text) {
  const m =
    /^(\d{1,2})(?:[:.h](\d{2}))?(?::\d{2}(?:\.\d+)?)?\s*(am|pm|a|p)?$/i.exec(
      text.trim(),
    );
  if (!m || (!m[2] && !m[3])) return null;
  let hours = Number(m[1]);
  const half = m[3]?.[0].toLowerCase();
  if (half && (hours < 1 || hours > 12)) return null;
  if (half === "p" && hours < 12) hours += 12;
  if (half === "a" && hours === 12) hours = 0;
  const minutes = Number(m[2] ?? 0);
  return hours < 24 && minutes < 60 ? [hours, minutes] : null;
}

export function atClock(dayText_, [hours, minutes]) {
  const date = asDate(dayText_);
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
}

function readMoment(text, how) {
  if (isTime(text)) return new Date(text).toISOString();
  const whole = readDay(text, how);
  if (whole) return whole;
  const m =
    /^(.+?)[ ,T]+(?:at )?(\d{1,2}(?:[:.h]\d{2}(?::\d{2})?)?\s*(?:am|pm|a|p)?)$/i.exec(
      text.trim(),
    );
  const clock = m && readClock(m[2]);
  const start = clock && readDay(m[1], how);
  return start ? atClock(start, clock) : null;
}

/** Reads "Dec 24, 2026", "24.12.2026 14:30", "tomorrow" or "1 Mar → 5 Mar". Null when
    it is no date. */
export function readDate(
  text,
  { dayFirst = false, today = dayText(new Date()) } = {},
) {
  const clean = String(text ?? "").trim();
  if (!clean || clean.length > 80) return null;
  const how = { dayFirst, today };
  const whole = readMoment(clean, how);
  if (whole) return { start: whole };
  const ends = clean.split(/\s*(?:→|–|—|\bto\b|\s-\s)\s*/);
  if (ends.length !== 2) return null;
  const [start, end] = ends.map((e) => readMoment(e, how));
  return start && end ? cleanDate({ start, end }) : null;
}

/* Writing them. */

const formats = new Map();
const formatter = (locale, options) => {
  const key = `${locale}:${JSON.stringify(options)}`;
  let made = formats.get(key);
  if (!made) {
    made = new Intl.DateTimeFormat(locale, options);
    formats.set(key, made);
  }
  return made;
};

const DAY_LOOKS = {
  short: { day: "numeric", month: "short", year: "numeric" },
  full: { day: "numeric", month: "long", year: "numeric" },
  numbers: { day: "2-digit", month: "2-digit", year: "numeric" },
};
const near = (text, today) => {
  const n = daysBetween(today, text);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n > 1 && n < 7)
    return formatter("en", { weekday: "long" }).format(asDate(text));
  if (n < -1 && n > -7)
    return `Last ${formatter("en", { weekday: "long" }).format(asDate(text))}`;
  return null;
};

/**
 * A date as people read it.
 *
 * @param locale the person's own, for the order of day and month
 * @param clock whether to say the time of something that has one
 */
export function dateText(
  value,
  { format = "short", locale = "en", today, clock = true } = {},
) {
  if (!value?.start) return "";
  if (value.start === TODAY) return "Today";
  const now = today ?? dayText(new Date());
  const thisYear = now.slice(0, 4);
  const one = (text) => {
    const date = asDate(text);
    const looks = { ...(DAY_LOOKS[format] ?? DAY_LOOKS.short) };
    if (format === "relative" && dayOf(text).slice(0, 4) === thisYear)
      looks.year = undefined;
    const said =
      (format === "relative" && near(text, now)) ||
      formatter(locale, looks).format(date);
    return isDay(text) || !clock
      ? said
      : `${said}, ${formatter(locale, { hour: "numeric", minute: "2-digit" }).format(date)}`;
  };
  if (!value.end) return one(value.start);
  if (!isDay(value.end) && dayOf(value.end) === dayOf(value.start) && clock)
    return `${one(value.start)} → ${formatter(locale, { hour: "numeric", minute: "2-digit" }).format(asDate(value.end))}`;
  return `${one(value.start)} → ${one(value.end)}`;
}

/** For formulas: "YYYY-MM-DD", "MMM D", "dddd". Anything in [brackets] stays. */
export function patternText(text, pattern, locale = "en") {
  const d = asDate(text);
  const name = (options) => formatter(locale, options).format(d);
  const hour = d.getHours();
  const parts = {
    YYYY: () => String(d.getFullYear()),
    YY: () => two(d.getFullYear() % 100),
    MMMM: () => name({ month: "long" }),
    MMM: () => name({ month: "short" }),
    MM: () => two(d.getMonth() + 1),
    M: () => String(d.getMonth() + 1),
    DD: () => two(d.getDate()),
    D: () => String(d.getDate()),
    dddd: () => name({ weekday: "long" }),
    ddd: () => name({ weekday: "short" }),
    HH: () => two(hour),
    H: () => String(hour),
    hh: () => two(hour % 12 || 12),
    h: () => String(hour % 12 || 12),
    mm: () => two(d.getMinutes()),
    m: () => String(d.getMinutes()),
    A: () => (hour < 12 ? "AM" : "PM"),
    a: () => (hour < 12 ? "am" : "pm"),
  };
  return pattern.replace(
    /\[([^\]]*)\]|YYYY|YY|M{1,4}|DD?|d{3,4}|HH?|hh?|mm?|[Aa]/g,
    (found, kept) => kept ?? parts[found]?.() ?? found,
  );
}
