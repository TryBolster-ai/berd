/* Days as "2027-01-31". Ad networks count in the time zone of the account, so today is not
   the same day everywhere. */

const DAY_MS = 86_400_000;

export function today(timeZone, now = new Date()) {
  const options = { year: "numeric", month: "2-digit", day: "2-digit" };
  try {
    return new Intl.DateTimeFormat("en-CA", { ...options, timeZone }).format(
      now,
    );
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export const addDays = (day, count) =>
  new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);

/** Every day from the first to the last, both included. */
export function daysBetween(from, to) {
  const days = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The same time in pieces of thirty days at most. */
export function monthsOf(from, to) {
  const pieces = [];
  for (let start = from; start <= to; start = addDays(start, 30)) {
    const end = addDays(start, 29);
    pieces.push({ from: start, to: end < to ? end : to });
  }
  return pieces;
}
