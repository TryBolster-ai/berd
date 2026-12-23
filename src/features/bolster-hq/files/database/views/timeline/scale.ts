import {
  addDays,
  addTo,
  asDate,
  daysBetween,
  startOf,
  type Zoom,
} from "../../model";

/* How days become places on a timeline. */

/** How wide a day is. */
export const DAY_WIDTH: Record<Zoom, number> = {
  week: 96,
  month: 34,
  quarter: 12,
  year: 4,
};
/** Room to go on before the first and after the last thing. */
const ROOM_DAYS: Record<Zoom, number> = {
  week: 21,
  month: 60,
  quarter: 180,
  year: 540,
};
/** Something dated 1920 by mistake must not make it a mile wide. */
const MOST_DAYS = 3_700;

export interface Scale {
  /** The day at the left edge. */
  first: string;
  days: number;
  zoom: Zoom;
}

/** Wide enough for everything on it, with today always in it. */
export function scaleFor(
  spans: { from: string; to: string }[],
  today: string,
  zoom: Zoom,
): Scale {
  const near = (day: string) =>
    Math.abs(daysBetween(today, day)) < MOST_DAYS / 2;
  const days = spans.flatMap((s) => [s.from, s.to]).filter(near);
  const room = ROOM_DAYS[zoom];
  const from = addDays(
    days.reduce((a, b) => (b < a ? b : a), today),
    -room,
  );
  const to = addDays(
    days.reduce((a, b) => (b > a ? b : a), today),
    room,
  );
  const first = startOf(from, zoom === "week" ? "month" : "quarter");
  return { first, days: daysBetween(first, to) + 1, zoom };
}

export const leftOf = ({ first, zoom }: Scale, day: string) =>
  daysBetween(first, day) * DAY_WIDTH[zoom];
export const dayAt = ({ first, zoom }: Scale, x: number) =>
  addDays(first, Math.floor(x / DAY_WIDTH[zoom]));
export const widthOf = ({ days, zoom }: Scale) => days * DAY_WIDTH[zoom];

export interface Mark {
  day: string;
  left: number;
  width: number;
  text: string;
}

/** The two lines of names above a timeline: months or years, and in them days, weeks
    or months. Only for the days between `from` and `to`, because years of days would
    be thousands of names. */
export function marksOf(
  scale: Scale,
  from: string,
  to: string,
  locale?: string,
  weekStart = 1,
): { large: Mark[]; small: Mark[] } {
  const { zoom } = scale;
  const say = (day: string, how: Intl.DateTimeFormatOptions) =>
    asDate(day).toLocaleDateString(locale, how);
  const list = (
    unit: "day" | "week" | "month" | "year",
    name: (day: string) => string,
  ) => {
    const out: Mark[] = [];
    let day = unit === "day" ? from : startOf(from, unit, weekStart);
    while (day <= to) {
      const next = unit === "day" ? addDays(day, 1) : addTo(day, 1, `${unit}s`);
      const left = Math.max(0, leftOf(scale, day));
      out.push({
        day,
        left,
        width: leftOf(scale, next) - left,
        text: name(day),
      });
      day = next;
    }
    return out;
  };
  const month = (d: string) => say(d, { month: "long", year: "numeric" });
  switch (zoom) {
    case "week":
      return {
        large: list("month", month),
        small: list("day", (d) => say(d, { weekday: "short", day: "numeric" })),
      };
    case "month":
      return {
        large: list("month", month),
        small: list("day", (d) => String(Number(d.slice(8)))),
      };
    case "quarter":
      return {
        large: list("month", month),
        small: list("week", (d) => String(Number(d.slice(8)))),
      };
    default:
      return {
        large: list("year", (d) => d.slice(0, 4)),
        small: list("month", (d) => say(d, { month: "short" })),
      };
  }
}

/** What a click on an empty line starts with. */
export const FIRST_DAYS: Record<Zoom, number> = {
  week: 1,
  month: 3,
  quarter: 14,
  year: 60,
};
