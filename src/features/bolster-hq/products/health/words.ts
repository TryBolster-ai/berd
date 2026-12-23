import { day, plural, type Tone } from "../parts";
import type { Release, Verdict } from "../types";
import type { ChartWeek } from "./weeks";

/* How numbers read on the Health pages, so that a graph, its list and what a screen
   reader says never tell the same thing in two ways. */

export const NOT_MEASURED = "Not measured";

export const count = (n: number) => n.toLocaleString("en-GB");
export const each = (n: number) => n.toFixed(1);
/** The numbers beside a graph. When all of them are whole hundreds, thousands are
    shortened to "12k" or "12.5k". Otherwise two of them could read the same. */
export const axisNumbers = (ticks: number[]) => {
  if (!ticks.every(Number.isInteger)) return ticks.map(each);
  const round = ticks.every((n) => n % 100 === 0);
  return ticks.map((n) =>
    round && n >= 1000
      ? `${(n / 1000).toLocaleString("en-GB")}k`
      : n.toLocaleString("en-GB"),
  );
};
export const counted = (n: number | null | undefined) =>
  n == null ? NOT_MEASURED : count(n);

/** The number of a week that is not over. */
export const soFar = (number: string) => `${number} so far`;

/** Without the year, which there is no room for under a graph. */
export const axisDay = (week: string) => day(week).replace(/ \d{4}$/, "");

export const weekName = (week: ChartWeek) =>
  week.soFar ? "This week, so far" : `Week of ${day(week.week)}`;

export const weekBugs = ({ open, fixed }: ChartWeek) =>
  open + fixed
    ? `${plural(open + fixed, "bug")} reported, ${open || "none"} still open`
    : "No bugs reported";

export const weekFacts = (week: ChartWeek) =>
  week.people === null
    ? [NOT_MEASURED, weekBugs(week)]
    : [
        `${count(week.people)} ${week.people === 1 ? "person" : "people"}`,
        week.usesEach === null
          ? "No uses"
          : `${each(week.usesEach)} uses per person`,
        weekBugs(week),
      ];

export const VERDICT: Record<Verdict, { name: string; tone: Tone }> = {
  worked: { name: "Worked", tone: "info" },
  worse: { name: "Made things worse", tone: "bad" },
  cant_tell: { name: "Can't tell", tone: "plain" },
  too_early: { name: "Too early", tone: "plain" },
};

/** A change that made things worse is red wherever its number shows. */
export const releaseColour = ({ verdict }: Release) =>
  verdict === "worse" ? "var(--b-danger-ink)" : "var(--b-pitch)";

/** The weeks before it against the weeks after it. */
export function beforeAndAfter({ before, after }: Release) {
  const people = (n: number) => count(Math.round(n));
  if (before && after)
    return `People ${people(before.people)} to ${people(after.people)} · uses ${each(before.usesEach)} to ${each(after.usesEach)}`;
  if (before)
    return `People ${people(before.people)} · uses ${each(before.usesEach)} before it`;
  if (after)
    return `People ${people(after.people)} · uses ${each(after.usesEach)} after it`;
  return NOT_MEASURED;
}
