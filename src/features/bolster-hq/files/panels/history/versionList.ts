import type { FileVersion } from "../../types";
import { dayOf, momentOf, timeOf } from "../when";

/** One line of the history: a version, or a run of small ones folded together,
    newest first. */
export type VersionRow = FileVersion[];

export interface VersionDay {
  day: string;
  rows: VersionRow[];
}

/* Two lines are as short as one that has to be opened. */
const FOLD_FROM = 3;

/**
 * The history by day. A run of plain edits folds into one line, so that what an
 * agent did, an upload, a named version or going back stands out between them.
 *
 * @param versions newest first
 */
export function versionDays(
  versions: FileVersion[],
  {
    onlyNamed = false,
    now = new Date(),
  }: { onlyNamed?: boolean; now?: Date } = {},
): VersionDay[] {
  const newest = versions[0];
  const plain = (v: FileVersion) =>
    v.kind === "edit" && !v.name && v !== newest;
  const days: VersionDay[] = [];
  let run: FileVersion[] = [];
  const endRun = () => {
    if (run.length >= FOLD_FROM) days.at(-1)?.rows.push(run);
    else for (const v of run) days.at(-1)?.rows.push([v]);
    run = [];
  };
  for (const v of versions) {
    if (onlyNamed && !v.name) continue;
    const day = dayOf(v.updatedAt, now);
    if (days.at(-1)?.day !== day) {
      endRun();
      days.push({ day, rows: [] });
    }
    if (plain(v)) run.push(v);
    else {
      endRun();
      days.at(-1)?.rows.push([v]);
    }
  }
  endRun();
  return days;
}

/** When the work in a line was done. */
export function timesOf(row: VersionRow) {
  const from = timeOf(row[row.length - 1].createdAt);
  const to = timeOf(row[0].updatedAt);
  return row.length === 1 || from === to ? to : `${from} – ${to}`;
}

/** Everyone who worked on it, each once. */
export const authorsOf = (row: VersionRow) => [
  ...new Set(row.flatMap((v) => v.authors)),
];

/** What a version is called in a sentence. */
export const versionName = (version: FileVersion, now?: Date) =>
  version.name ? `“${version.name}”` : momentOf(version.updatedAt, now);

/** The same after "back to", where a time alone would sound like the clock. */
export const versionNamed = (version: FileVersion, now?: Date) =>
  version.name
    ? versionName(version)
    : `the version of ${versionName(version, now)}`;

/** What is special about a version, or null for a plain edit. */
export function specialOf(version: FileVersion, versions: FileVersion[]) {
  if (version.kind === "create") return "First version";
  if (version.kind === "upload")
    return version.seq === 1 ? "Uploaded" : "Replaced by an upload";
  if (version.kind === "agent") return "Edited by an agent";
  if (version.kind === "template") return "Started from a template";
  if (version.kind === "restore") {
    const from = versions.find((v) => v.id === version.restoredFrom);
    return from ? `Went back to ${versionNamed(from)}` : "Went back";
  }
  return null;
}
