/* Days as people write them. What is saved is the day itself, so "tomorrow" becomes
   "Yesterday" the day after, and is read the same in every time zone. */

/** A day as 2026-12-24. */
export type Day = string;

export const dayOf = (date: Date): Day =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");

/** Noon, so that no change of the clocks moves it to the day before. */
export const dateOf = (day: Day) => new Date(`${day}T12:00:00`);

export const isDay = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && dayOf(dateOf(text)) === text;

export const plusDays = (day: Day, days: number): Day => {
  const date = dateOf(day);
  date.setDate(date.getDate() + days);
  return dayOf(date);
};

const DAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
/** "fri" and "tues" work, "f" does not. */
const named = (list: string[], word: string) =>
  word.length >= 3 ? list.findIndex((n) => n.startsWith(word)) : -1;

const daysBetween = (from: Day, to: Day) =>
  Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);

/** A day by its number in a month, or null when that month has no such day. */
function dayIn(year: number, month: number, day: number): Day | null {
  const date = new Date(year, month, day, 12);
  return date.getMonth() === month ? dayOf(date) : null;
}

/**
 * The day someone means, or null when it is none. Half words work while they type.
 *
 * "friday" is the first one after today and "next friday" the one in the week after
 * this one. A date without a year is the next one there will be. Dates such as 3/4
 * are left alone, because half the world reads those the other way round.
 */
export function readDay(typed: string, today: Day = dayOf(new Date())) {
  const text = typed
    .toLowerCase()
    .replace(/[,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < 2) return null;
  for (const [word, days] of [
    ["today", 0],
    ["tomorrow", 1],
    ["yesterday", -1],
  ] as const)
    if (text.length >= 3 && word.startsWith(text)) return plusDays(today, days);
  if (isDay(text)) return text;

  const now = dateOf(today);
  const [first, second, third] = text.split(" ");

  const counted = /^(?:in )?(\d{1,3}) (day|week|month|year)s?$/.exec(text);
  if (counted) {
    const n = Number(counted[1]);
    if (counted[2] === "day") return plusDays(today, n);
    if (counted[2] === "week") return plusDays(today, n * 7);
    const months = counted[2] === "month" ? n : n * 12;
    return monthsOn(today, months);
  }

  if (["next", "this", "last"].includes(first) && second && !third) {
    if (second === "week")
      return plusDays(today, { next: 7, this: 0, last: -7 }[first] ?? 0);
    if (second === "month")
      return monthsOn(today, { next: 1, this: 0, last: -1 }[first] ?? 0);
    const weekday = named(DAYS, second);
    if (weekday < 0) return null;
    // Weeks start on Monday here, so that Sunday belongs to the week before it.
    const monday = plusDays(today, -((now.getDay() + 6) % 7));
    const inWeek = plusDays(monday, (weekday + 6) % 7);
    return plusDays(inWeek, { next: 7, this: 0, last: -7 }[first] ?? 0);
  }
  if (!second) {
    const weekday = named(DAYS, first);
    if (weekday < 0) return null;
    return plusDays(today, (weekday - now.getDay() + 7) % 7 || 7);
  }

  const number = /^(\d{1,2})(?:st|nd|rd|th)?$/;
  const [a, b] = number.test(first) ? [second, first] : [first, second];
  const month = named(MONTHS, a);
  const day = number.exec(b)?.[1];
  if (month < 0 || !day) return null;
  if (third) {
    return /^\d{4}$/.test(third)
      ? dayIn(Number(third), month, Number(day))
      : null;
  }
  const year = now.getFullYear();
  const next = dayIn(year, month, Number(day));
  // The 29th of February is not in every year.
  if (next && next >= today) return next;
  return dayIn(year + 1, month, Number(day)) ?? next;
}

const PHRASES = [
  "today",
  "tomorrow",
  "yesterday",
  ...DAYS,
  ...["next", "last"].flatMap((which) =>
    ["week", "month", ...DAYS.slice(1), DAYS[0]].map((w) => `${which} ${w}`),
  ),
];

/** The days someone may be about to write, so that "next" offers a few and does not
    look like the end of it. The one that is written out comes first. */
export function findDays(typed: string, today: Day = dayOf(new Date())): Day[] {
  const text = typed.toLowerCase().trimStart();
  const exact = readDay(text, today);
  if (text.trim().length < 2) return exact ? [exact] : [];
  const number = /^(in \d{1,3}) ?([dwmy]?)[a-z]*$/.exec(text);
  const phrases = number
    ? ["days", "weeks", "months"]
        .filter((unit) => unit.startsWith(number[2]))
        .map((unit) => `${number[1]} ${unit}`)
    : PHRASES.filter((phrase) => phrase.startsWith(text));
  const days = [exact, ...phrases.map((phrase) => readDay(phrase, today))];
  return [...new Set(days.filter((day) => day !== null))].slice(0, 3);
}

/** The same day some months on. The 31st becomes the last day of a shorter month. */
export function monthsOn(day: Day, months: number): Day {
  const date = dateOf(day);
  const wanted = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(wanted, last));
  return dayOf(date);
}

/** How a day is shown: close ones by name, others as a date. */
export function dayText(day: Day, today: Day = dayOf(new Date())): string {
  if (!isDay(day)) return day;
  const away = daysBetween(today, day);
  if (away === 0) return "Today";
  if (away === 1) return "Tomorrow";
  if (away === -1) return "Yesterday";
  const date = dateOf(day);
  if (away > 1 && away < 7)
    return date.toLocaleDateString(undefined, { weekday: "long" });
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year:
      date.getFullYear() === dateOf(today).getFullYear()
        ? undefined
        : "numeric",
  });
}

/** With its weekday and year, for the calendar and for what a mouse rests on. */
export const fullDayText = (day: Day) =>
  dateOf(day).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** The day a week starts on where this person is, 0 being Sunday. */
export function firstWeekday(locale = navigator.language): number {
  // Not in TypeScript's own list yet, and older browsers have it as a value.
  const info = new Intl.Locale(locale) as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number };
    weekInfo?: { firstDay: number };
  };
  return ((info.getWeekInfo?.() ?? info.weekInfo)?.firstDay ?? 1) % 7;
}

/** The six weeks a calendar shows for a month. */
export function monthDays(day: Day, startsOn = firstWeekday()): Day[] {
  const first = `${day.slice(0, 8)}01`;
  const early = (dateOf(first).getDay() - startsOn + 7) % 7;
  const start = plusDays(first, -early);
  return Array.from({ length: 42 }, (_, i) => plusDays(start, i));
}
