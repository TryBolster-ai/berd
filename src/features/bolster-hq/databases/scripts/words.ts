import type { DbRun, DbStatement } from "../types";

export const numberOf = (n: number) => n.toLocaleString();

export const countOf = (n: number, one: string, many = `${one}s`) =>
  `${numberOf(n)} ${n === 1 ? one : many}`;

/** How long something took, as exact as anyone needs. */
export function durationOf(ms: number) {
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1_000;
  if (seconds < 59.95) return `${seconds.toFixed(1)} s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

/** What statements did that are done, and how long they took together. Nothing while one of
    them is not done. */
export function howItWent(statements: readonly DbStatement[]): string {
  if (statements.some((s) => s.status !== "done")) return "";
  const sum = (of: "ms" | "affectedRows") =>
    statements.reduce((all, s) => all + (s[of] ?? 0), 0);
  const changed = sum("affectedRows");
  const found = statements.findLast((s) => s.rowCount !== undefined)?.rowCount;
  return [
    durationOf(sum("ms")),
    ...(found === undefined ? [] : [countOf(found, "row")]),
    ...(changed ? [`${countOf(changed, "row")} changed`] : []),
  ].join(" · ");
}

/** How a run goes or went, in one line. */
export function aboutRun(
  { status, total, done, startedAt, finishedAt }: DbRun,
  now: number,
): string {
  const ms =
    (finishedAt ? Date.parse(finishedAt) : now) - Date.parse(startedAt);
  const took = durationOf(Math.max(0, ms));
  const part = `${numberOf(done)} of ${countOf(total, "statement")} done`;
  switch (status) {
    case "running":
      return total === 0
        ? "Starting"
        : `Running ${numberOf(Math.min(done + 1, total))} of ${numberOf(total)} · ${took}`;
    case "done":
      return `Done · ${countOf(total, "statement")} · ${took}`;
    case "failed":
      return `Failed · ${part}`;
    case "stopped":
      return `Stopped · ${part}`;
    case "lost":
      return "Not known how it ended";
  }
}

/** What a run that did not get through left behind, or null when there is nothing to say. */
export function whatIsLeft({ status, done, undoneFrom }: DbRun): string | null {
  if (status === "lost")
    return "HQ lost sight of this run. Look in the database what it did before you run it again.";
  if (undoneFrom !== null)
    return `There was no COMMIT for the BEGIN in line ${undoneFrom}, so the database undid everything after it.`;
  if ((status === "failed" || status === "stopped") && done > 0)
    return done === 1
      ? "The statement before it ran, and what it did stays."
      : `The ${numberOf(done)} statements before it ran, and what they did stays.`;
  return null;
}
