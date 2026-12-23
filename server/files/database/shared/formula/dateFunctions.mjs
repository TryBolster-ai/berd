import {
  addTo,
  between,
  cleanDate,
  dayText,
  daysBetween,
  patternText,
  readDate,
  startOf,
} from "../dates.mjs";
import { asMoment, asNumber, asUnit, onDate } from "./values.mjs";

/* What a formula can do with dates. See functions.mjs. */

/** The first day of the ISO week is Monday, and week 1 has the first Thursday. */
const weekOf = (date) => {
  const monday = startOf(dayText(date), "week");
  const thursday = addTo(monday, 3, "days");
  return (
    Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1
  );
};

export const DATE_FUNCTIONS = {
  now: {
    takes: [0, 0],
    gives: "date",
    run: (c) => ({ start: c.now }),
    example: "now()",
  },
  today: {
    takes: [0, 0],
    gives: "date",
    run: (c) => ({ start: c.today }),
    example: "today()",
  },
  minute: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) => onDate((d) => d.getMinutes())(v),
  },
  hour: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) => onDate((d) => d.getHours())(v),
  },
  // 1 for Monday to 7 for Sunday, as in Notion.
  day: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) => onDate((d) => d.getDay() || 7)(v),
  },
  date: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) => onDate((d) => d.getDate())(v),
  },
  week: { takes: [1, 1], gives: "number", run: (_, v) => onDate(weekOf)(v) },
  month: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) => onDate((d) => d.getMonth() + 1)(v),
  },
  year: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) => onDate((d) => d.getFullYear())(v),
  },
  dateAdd: {
    takes: [3, 3],
    gives: "date",
    run: (_, v, n, unit) => {
      const date = asMoment(v);
      const u = asUnit(unit);
      return (
        date && {
          start: addTo(date.start, asNumber(n), u),
          ...(date.end && { end: addTo(date.end, asNumber(n), u) }),
        }
      );
    },
    example: 'dateAdd(prop("Start"), 7, "days")',
  },
  dateSubtract: {
    takes: [3, 3],
    gives: "date",
    run: (c, v, n, unit) =>
      DATE_FUNCTIONS.dateAdd.run(c, v, -asNumber(n), unit),
  },
  dateBetween: {
    takes: [3, 3],
    gives: "number",
    run: (_, a, b, unit) => {
      const [to, from] = [asMoment(a), asMoment(b)];
      const u = asUnit(unit);
      return to && from ? between(from.start, to.start, u) : null;
    },
    example: 'dateBetween(prop("Due"), today(), "days")',
  },
  dateRange: {
    takes: [2, 2],
    gives: "date",
    run: (_, a, b) => {
      const [start, end] = [asMoment(a), asMoment(b)];
      return start && end
        ? cleanDate({ start: start.start, end: end.end ?? end.start })
        : null;
    },
  },
  dateStart: {
    takes: [1, 1],
    gives: "date",
    run: (_, v) => onDate((_d, date) => ({ start: date.start }))(v),
  },
  dateEnd: {
    takes: [1, 1],
    gives: "date",
    run: (_, v) => onDate((_d, date) => ({ start: date.end ?? date.start }))(v),
  },
  timestamp: {
    takes: [1, 1],
    gives: "number",
    run: (_, v) => onDate((d) => d.getTime())(v),
  },
  fromTimestamp: {
    takes: [1, 1],
    gives: "date",
    run: (_, v) => {
      const date = new Date(asNumber(v));
      return Number.isNaN(date.getTime())
        ? null
        : { start: date.toISOString() };
    },
  },
  formatDate: {
    takes: [2, 2],
    gives: "text",
    run: (c, v, pattern) =>
      onDate((_d, date) => patternText(date.start, c.text(pattern), c.locale))(
        v,
      ) ?? "",
    example: 'formatDate(prop("Due"), "D MMMM YYYY")',
  },
  parseDate: {
    takes: [1, 1],
    gives: "date",
    run: (c, v) => readDate(c.text(v)),
  },
};
