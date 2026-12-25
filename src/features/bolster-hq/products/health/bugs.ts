import { day, plural } from "../parts";
import type { Bug, Change } from "../types";
import { mondayOf, addWeeks } from "./weeks";

/* What the Bugs page says about a bug. The order to fix them in is the server's. */

const DAY = 86_400_000;

export const isOpen = (bug: Bug) => bug.status === "open";

export const whoItHits = (bug: Bug) =>
  bug.nextOnly
    ? "No customers"
    : bug.companies.length
      ? plural(bug.companies.length, "company", "companies")
      : "Not known";

/** "Open 9 weeks". Days for the first two weeks, when a day still matters. */
export function openFor(bug: Bug, now: Date) {
  const days = Math.floor((now.getTime() - Date.parse(bug.reportedAt)) / DAY);
  if (days < 1) return "Open less than a day";
  return `Open ${days < 14 ? plural(days, "day") : plural(Math.floor(days / 7), "week")}`;
}

/** The day its fix is planned for. A day that passed says that it is late. */
export function fixDay({ fixBy }: Bug, now: Date) {
  const today = now.toISOString().slice(0, 10);
  if (!fixBy) return "No day yet";
  if (fixBy === today) return "Today";
  return fixBy < today ? `${day(fixBy)}, late` : day(fixBy);
}

/** Open bugs with a day for their fix that is not after this week. */
export function fixesThisWeek(bugs: Bug[], now: Date) {
  const next = addWeeks(mondayOf(now), 1);
  return bugs.filter((b) => isOpen(b) && b.fixBy && b.fixBy < next).length;
}

/** How long the last eight fixes took, as the middle one, so that one that waited for
    months does not hide how fast most of them are. */
export function daysToFix(bugs: Bug[]): { days: number; of: number } | null {
  const took = bugs
    .flatMap((b) =>
      b.status === "fixed" && b.fixedAt
        ? [
            {
              at: b.fixedAt,
              ms: Date.parse(b.fixedAt) - Date.parse(b.reportedAt),
            },
          ]
        : [],
    )
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8)
    .map((b) => b.ms)
    .sort((a, b) => a - b);
  if (!took.length) return null;
  const middle =
    (took[Math.floor((took.length - 1) / 2)] +
      took[Math.floor(took.length / 2)]) /
    2;
  return { days: Math.round(middle / DAY), of: took.length };
}

export interface BugStep {
  title: string;
  detail: string;
  done: boolean;
}

/** How far a fix is that is not built yet. */
const BUILDS: Partial<Record<Change["status"], string>> = {
  building: "It is building it now",
  coding: "Somebody is coding it now",
  stuck: "It stopped and needs a person",
};

/** What was done about a bug and what is left. Only what HQ saw happen: it does not know
    whether anyone told the people who reported it. */
export function stepsOf(
  bug: Bug,
  change: Change | undefined,
  productName: string,
): BugStep[] {
  const filed: BugStep = {
    title: `Filed under ${productName}`,
    detail: bug.sortedBy && `Sorted by ${bug.sortedBy}`,
    done: true,
  };
  if (bug.status === "not_a_bug")
    return [filed, { title: "Not a bug", detail: "", done: true }];
  if (!change || change.status === "dropped")
    return [
      filed,
      bug.status === "fixed"
        ? {
            title: "Fixed",
            detail: bug.fixedAt ? day(bug.fixedAt) : "",
            done: true,
          }
        : {
            title: "Fix planned",
            detail: "Nobody asked for a plan yet",
            done: false,
          },
    ];
  const at = (title: string, when: string | null, until: string): BugStep => ({
    title,
    detail: when ? day(when) : until,
    done: when !== null,
  });
  return [
    filed,
    {
      title: "Fix planned",
      detail: change.plan
        ? ""
        : change.coder
          ? "It is coded without one"
          : "It is writing the plan",
      done: change.plan !== null,
    },
    at("Fix built", change.readyAt, BUILDS[change.status] ?? "Not started"),
    at("Merged", change.mergedAt, "Only a person merges"),
    at("With customers", change.liveAt, "After the next release"),
  ];
}
