/* Dates in lists: as short as they can be without being unclear. */

/* Kept, because making one takes far longer than using it and a list shows two dates
   on each line. */
const TIME = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const THIS_YEAR = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const EARLIER = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const FULL = new Intl.DateTimeFormat(undefined, {
  dateStyle: "long",
  timeStyle: "short",
});

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The time today, "Yesterday", the day this year, and the full date before. */
export function shortDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((day(now).getTime() - day(date).getTime()) / 864e5);
  if (days === 0) return TIME.format(date);
  if (days === 1) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return (sameYear ? THIS_YEAR : EARLIER).format(date);
}

/** The day it is here, as the server writes days: 2026-12-24. */
export const todayHere = (now = new Date()) =>
  [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");

export const fullDate = (iso: string) => FULL.format(new Date(iso));
