/* When each routine of a product manager runs. */

const DAY = 86_400_000;

export const ROUTINES = {
  check: {
    name: "Morning check",
    help: "Sorts new bugs, plans the next fix and says what needs you",
    when: "Weekdays",
    time: "06:00",
    fits: ({ weekday }) => weekday >= 1 && weekday <= 5,
  },
  suggest: {
    name: "Suggestions",
    help: "Brings up to three: the problem, the solution and the proof",
    when: "Mondays",
    time: "07:00",
    fits: ({ weekday }) => weekday === 1,
  },
  usage: {
    name: "What changed",
    help: "Compares usage with four weeks before and says what each release did",
    when: "Every 4 weeks",
    time: "07:30",
    // A Monday, 4 weeks after the last one.
    fits: ({ weekday, date }, last) =>
      weekday === 1 && (!last || date.getTime() - Date.parse(last) > 26 * DAY),
  },
  competitors: {
    name: "Competitors",
    help: "Reads competitors' own pages again, line by line",
    when: "Once a month",
    time: "05:00",
    fits: ({ day }) => day === 1,
  },
};

export const isTimezone = (timezone) => {
  // Without one, Intl takes the server's own.
  if (typeof timezone !== "string" || !timezone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** What a clock and calendar in `timezone` show at a moment. */
function clockAt(date, timezone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      weekday: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return {
    date,
    weekday: WEEKDAYS.indexOf(parts.weekday),
    day: Number(parts.day),
    time: `${parts.hour}:${parts.minute}`,
  };
}

const STEP = 15 * 60_000;

/**
 * The next time a routine runs, after `after`. Found by walking the clock a quarter of
 * an hour at a time, so times are on the quarter, and a day when the clocks change
 * needs no rule of its own: a time that is skipped that night runs the day after.
 */
export function nextRun(kind, { time, timezone, after, last }) {
  const routine = ROUTINES[kind];
  let at = Math.floor(after.getTime() / STEP) * STEP + STEP;
  for (const end = at + 70 * DAY; at < end; at += STEP) {
    const clock = clockAt(new Date(at), timezone);
    if (clock.time === time && routine.fits(clock, last))
      return new Date(at).toISOString();
  }
  // Cannot happen for a time on the quarter, which is checked before it is stored.
  throw new Error(`No time for ${kind} at ${time} in ${timezone}`);
}

/** "6:07" becomes "06:00". Anything that is no time is null. */
export function readTime(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const [hour, minute] = [Number(match[1]), Number(match[2])];
  if (hour > 23 || minute > 59) return null;
  const quarter = Math.floor(minute / 15) * 15;
  return `${String(hour).padStart(2, "0")}:${String(quarter).padStart(2, "0")}`;
}
