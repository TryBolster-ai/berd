/* What two of GitHub's comparisons say about the same change. */

/** What a change does to each file: the lines it adds and takes away, without where they
    stand. GitHub gives none for pictures, very large files and files that only moved, and
    there it is what the file is afterwards. */
const linesIn = (files) =>
  files
    .map(({ filename, previous_filename: old, status, sha, patch }) => [
      filename,
      old ?? "",
      patch?.split("\n").filter((line) => /^[+-]/.test(line)) ?? [status, sha],
    ])
    .sort(([a], [b]) => (a < b ? -1 : 1));

/** Whether two commits hold the same change, as far as its lines tell. Not whether somebody
    touched it in between: a line that was only moved is still the same line. */
export const sameLines = (a, b) =>
  JSON.stringify(linesIn(a)) === JSON.stringify(linesIn(b));

/** A file with the place of its lines. Two that begin at the same commit are the same when
    the whole file is.

    When not, somebody brought the branch up to date in between, and the file holds what
    others did as well. Then it is the changed lines with the few that GitHub shows around
    them, but without their numbers, which others move. So it also counts as changed when
    others did something right beside it, which is one question too many. And a line that was
    moved to where the same few lines stand around it goes unseen, only then. */
const placed = ({ status, sha, patch }, isSameStart) =>
  JSON.stringify([
    status,
    isSameStart ? sha : (patch?.replace(/^@@ .*? @@/gm, "@@") ?? sha),
  ]);

/** The files that somebody changed between two looks at the same branch, each compared with
    the newest code of its time.

    It goes by the files and not by the commits: what others did to the newest code is not
    this change's, also when somebody brought the branch up to date with it. A line that was
    moved counts. It used not to, but one that asks whether somebody may delete a thing helps
    nobody once it comes after the deleting. */
export function changedSince(last, now) {
  const isSameStart = last.merge_base_commit.sha === now.merge_base_commit.sha;
  const place = (file) => placed(file, isSameStart);
  const before = new Map(last.files.map((f) => [f.filename, place(f)]));
  const names = new Set(now.files.map((f) => f.filename));
  return [
    ...now.files.filter((f) => before.get(f.filename) !== place(f)),
    ...last.files
      .filter((f) => !names.has(f.filename))
      .map(({ filename }) => ({
        filename,
        patch: "(as it was before this change)",
      })),
  ];
}
