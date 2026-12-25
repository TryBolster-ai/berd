import type { FileDiff } from "@/shared/types/messages";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * goose writes the diffs of Codex, Claude Code and the others into text:
 * `+++ PATH`, then the new file, or `--- PATH`, the old text, `+++ PATH`, the
 * new text. Both paths are the whole path and the same.
 *
 * Only that exact form counts. The output of `diff` or `git diff` looks alike,
 * but it is what a command printed and has to stay readable as it came.
 */
function readFlattenedDiff(text: string): FileDiff | null {
  const header = /^(\+\+\+|---) ((?:\/|[A-Za-z]:[\\/])[^\n]*)\n/.exec(text);
  if (!header) return null;
  const [start, sign, path] = header;
  const body = text.slice(start.length);
  if (sign === "+++") {
    return isPatchHunk(body) ? null : { path, oldText: null, newText: body };
  }
  const separator = `\n+++ ${path}\n`;
  const end = body.indexOf(separator);
  if (end === -1) return null;
  const newText = body.slice(end + separator.length);
  return isPatchHunk(newText)
    ? null
    : { path, oldText: body.slice(0, end), newText };
}

function isPatchHunk(text: string): boolean {
  return /^@@ -\d/.test(text);
}

/** The change one item of a tool call's content describes, if it describes one. */
export function fileDiffFromContent(item: unknown): FileDiff | null {
  if (!isRecord(item)) return null;
  if (item.type === "diff") {
    return typeof item.path === "string" && typeof item.newText === "string"
      ? {
          path: item.path,
          oldText: typeof item.oldText === "string" ? item.oldText : null,
          newText: item.newText,
        }
      : null;
  }
  const { content } = item;
  return item.type === "content" &&
    isRecord(content) &&
    content.type === "text" &&
    typeof content.text === "string"
    ? readFlattenedDiff(content.text)
    : null;
}

export type DiffRow =
  | { kind: "same" | "added" | "removed"; text: string }
  | { kind: "gap"; count: number };

/** Unchanged lines around a change, so that a person sees where it is. */
const CONTEXT_LINES = 3;

/** Above this many pairs of lines, comparing them would hold up the screen. */
const MAX_COMPARED_PAIRS = 1_000_000;

function toLines(text: string | null): string[] {
  if (!text) return [];
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Longest common subsequence: which lines stayed, which went and which came. */
function compareLines(before: string[], after: string[]): DiffRow[] {
  const removed = (text: string): DiffRow => ({ kind: "removed", text });
  const added = (text: string): DiffRow => ({ kind: "added", text });
  if (before.length * after.length > MAX_COMPARED_PAIRS) {
    return [...before.map(removed), ...after.map(added)];
  }
  const width = after.length + 1;
  const lengths = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] =
        before[i] === after[j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      rows.push({ kind: "same", text: before[i] });
      i += 1;
      j += 1;
    } else if (
      j >= after.length ||
      (i < before.length &&
        lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])
    ) {
      rows.push(removed(before[i]));
      i += 1;
    } else {
      rows.push(added(after[j]));
      j += 1;
    }
  }
  return rows;
}

/** Fold the unchanged lines nobody needs to see into a count of them. */
function foldUnchanged(rows: DiffRow[]): DiffRow[] {
  const changedAt = rows.flatMap((row, index) =>
    row.kind === "same" ? [] : [index],
  );
  const folded: DiffRow[] = [];
  let next = 0;
  for (const [index, row] of rows.entries()) {
    while (changedAt[next] < index - CONTEXT_LINES) next += 1;
    const isNear =
      next < changedAt.length && changedAt[next] <= index + CONTEXT_LINES;
    const last = folded.at(-1);
    if (isNear) folded.push(row);
    else if (last?.kind === "gap") last.count += 1;
    else folded.push({ kind: "gap", count: 1 });
  }
  return folded;
}

/** The change as a person reads it: line by line, with a little around it. */
export function diffRows({
  oldText,
  newText,
}: Pick<FileDiff, "oldText" | "newText">): DiffRow[] {
  const before = toLines(oldText);
  const after = toLines(newText);
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  ) {
    start += 1;
  }
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  const same = (text: string): DiffRow => ({ kind: "same", text });
  return foldUnchanged([
    ...before.slice(0, start).map(same),
    ...compareLines(
      before.slice(start, before.length - end),
      after.slice(start, after.length - end),
    ),
    ...before.slice(before.length - end).map(same),
  ]);
}
