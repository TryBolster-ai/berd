/* What a release did to how a product is used. */

const DAY = 86_400_000;
const WEEK = 7 * DAY;

/** The Monday of a date's week, as YYYY-MM-DD. */
export function mondayOf(value) {
  const date = new Date(value);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
const addWeeks = (monday, n) =>
  new Date(Date.parse(monday) + n * WEEK).toISOString().slice(0, 10);

function average(usage, weeks) {
  const found = weeks.map((week) => usage.find((u) => u.week === week));
  // One missing week would make the other look like the average of both.
  if (found.some((u) => !u)) return null;
  const sum = (key) => found.reduce((total, u) => total + u[key], 0);
  const people = sum("people") / weeks.length;
  return {
    people: Math.round(people),
    usesEach: people
      ? Math.round((sum("uses") / weeks.length / people) * 10) / 10
      : 0,
    uses: sum("uses") / weeks.length,
  };
}

/** Less than this is what a week does by itself. */
const NOTICEABLE = 0.05;

/**
 * Compares the 2 weeks before a release with its third and fourth week. The first two
 * are left out, because people try what is new and that passes.
 *
 * "Can't tell" is an answer. When another release came in between, or a week was not
 * counted, no number here could say which of them did it.
 */
export function judge(release, { releases, usage, now }) {
  const week = mondayOf(release.at);
  const before = average(usage, [addWeeks(week, -2), addWeeks(week, -1)]);
  const after = average(usage, [addWeeks(week, 3), addWeeks(week, 4)]);
  const shown = (a) => a && { people: a.people, usesEach: a.usesEach };
  const answer = (verdict) => ({
    verdict,
    before: shown(before),
    after: shown(after),
  });
  // The fourth week has to be over.
  if (now < Date.parse(addWeeks(week, 5))) return answer("too_early");
  const start = Date.parse(addWeeks(week, -2));
  const end = Date.parse(addWeeks(week, 5));
  const another = releases.some((other) => {
    const at = Date.parse(other.at);
    return other.id !== release.id && at >= start && at < end;
  });
  if (another || !before?.uses || !after) return answer("cant_tell");
  const change = after.uses / before.uses - 1;
  if (Math.abs(change) < NOTICEABLE) return answer("cant_tell");
  return answer(change > 0 ? "worked" : "worse");
}
