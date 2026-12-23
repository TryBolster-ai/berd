import type { Bug, Release, UsageWeek } from "../types";

/* Weeks as the server names them: by their Monday, in UTC. A week nobody counted is not
   in the list it sends, and everything here keeps it apart from a week with no use. */

export const WEEK = 7 * 86_400_000;

export function mondayOf(at: Date | string): string {
  const date = new Date(at);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export const addWeeks = (week: string, count: number) =>
  new Date(Date.parse(week) + count * WEEK).toISOString().slice(0, 10);

/** null when nobody used it, because nobody has a number of uses then. */
export const usesEach = (week: UsageWeek | undefined) =>
  week?.people ? week.uses / week.people : null;

/** The last week that is over. A week that has only begun would look like a fall. */
export const lastWeek = (usage: UsageWeek[], now: Date) =>
  usage.find((u) => u.week === addWeeks(mondayOf(now), -1));

export interface StarCounts {
  /** How many of the four weeks were counted. */
  weeks: number;
  started: number | null;
  finished: number | null;
  failed: number | null;
}

/** The north star over the last four whole weeks. Weeks that counted an older north star
    are left out, because they are numbers of something else. */
export function lastFourWeeks(
  usage: UsageWeek[],
  star: string | undefined,
  now: Date,
): StarCounts {
  const end = mondayOf(now);
  const start = addWeeks(end, -4);
  const weeks = usage.filter(
    (u) =>
      u.week >= start &&
      u.week < end &&
      u.northStar === star &&
      u.finished !== null,
  );
  const sum = (key: "started" | "finished" | "failed") => {
    const counted = weeks.flatMap((u) => u[key] ?? []);
    return counted.length ? counted.reduce((a, b) => a + b, 0) : null;
  };
  return {
    weeks: weeks.length,
    started: sum("started"),
    finished: sum("finished"),
    failed: sum("failed"),
  };
}

export interface ChartWeek {
  week: string;
  /** This week, which is not over. */
  soFar: boolean;
  people: number | null;
  usesEach: number | null;
  /** Bugs reported in it, by whether they are still open. */
  open: number;
  fixed: number;
}

/** The last `count` weeks up to this one, one by one, whether they were counted or not. */
export function chartWeeks(
  usage: UsageWeek[],
  bugs: Bug[],
  count: number,
  now: Date,
): ChartWeek[] {
  const thisWeek = mondayOf(now);
  return Array.from({ length: count }, (_, i) => {
    const week = addWeeks(thisWeek, i + 1 - count);
    const counted = usage.find((u) => u.week === week);
    const reported = bugs.filter((b) => mondayOf(b.reportedAt) === week);
    return {
      week,
      soFar: week === thisWeek,
      people: counted?.people ?? null,
      usesEach: usesEach(counted),
      open: reported.filter((b) => b.status === "open").length,
      fixed: reported.filter((b) => b.status === "fixed").length,
    };
  });
}

/** More than this many numbers on the graph hide the lines under them. */
const MOST_MARKERS = 8;

export interface NumberedRelease {
  release: Release;
  number: number;
}

/** What reached customers, oldest first: the ones the graph marks, numbered, and the
    ones from before that. */
export function splitReleases(releases: Release[], from: string) {
  const sorted = [...releases].sort((a, b) => a.at.localeCompare(b.at));
  const shown = sorted.filter((r) => r.at >= from).slice(-MOST_MARKERS);
  return {
    shown: shown.map((release, i) => ({ release, number: i + 1 })),
    older: sorted.slice(0, sorted.length - shown.length),
  };
}
