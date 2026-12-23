import { FileError } from "../errors.mjs";

/* What a model answers with. Tags and not JSON, so text arrives as it is meant to
   be: models slip on quotes and line breaks inside JSON strings. It also works the
   same with every model provider. */

const inner = (text, tag) =>
  text.match(new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`))?.[1];

const all = (text, tag) =>
  [
    ...text.matchAll(
      new RegExp(`<${tag}((?:\\s[^>]*)?)>\\n?([\\s\\S]*?)\\n?</${tag}>`, "g"),
    ),
  ].map((m) => ({
    of: Object.fromEntries(
      [...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], a[2]]),
    ),
    body: m[2],
  }));

const CHANGES = [
  "replace",
  "insert",
  "delete",
  "rewrite",
  "swap",
  "title",
  "operations",
];

const range = (text) => {
  const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(text ?? "");
  if (!m) throw new FileError(`"${text}" does not name blocks. Write 3 or 3-5`);
  const first = Number(m[1]);
  const last = Number(m[2] ?? m[1]);
  if (first < 1 || last < first)
    throw new FileError(`"${text}" does not name blocks. Write 3 or 3-5`);
  return { from: first - 1, to: last };
};

/** What the model has written of its reply so far, to show while it writes. */
export const partialReply = (text) =>
  (text.split("<reply>")[1] ?? "").split(/<\/?r?e?p?l?y?$|<\/reply>/)[0].trim();

/**
 * @returns `reply` for the person, `look` for what the model wants to read before it
 *   answers, `start` for the template it chose, and the changes: `blocks` for pages,
 *   `swaps` for text, `rewrite` for either, `operations` for files that only their open
 *   editor can change
 */
export function readAnswer(text) {
  for (const tag of ["reply", ...CHANGES])
    if (
      new RegExp(`<${tag}[ >]`).test(text) &&
      !text.includes(`</${tag}>`) &&
      !new RegExp(`<${tag}[^>]*/>`).test(text)
    )
      throw new FileError(`<${tag}> was never closed. Write less at once`);

  const look = [
    ...all(text, "search").map((s) => ({ search: s.body.trim() })),
    ...all(text, "open").map((o) => ({ open: o.body.trim() })),
  ].filter((l) => Object.values(l)[0]);
  const reply = inner(text, "reply")?.trim() ?? "";
  const start = inner(text, "start_from")?.trim() || null;
  if (!reply && !start && look.length === 0)
    throw new FileError("Start with a <reply>");

  const operations = inner(text, "operations");
  let list = null;
  if (operations !== undefined)
    try {
      list = JSON.parse(operations);
    } catch (err) {
      throw new FileError(`<operations> is not valid JSON: ${err.message}`);
    }
  if (list && !Array.isArray(list))
    throw new FileError("<operations> must be a JSON list");

  return {
    reply,
    look,
    start,
    title: inner(text, "title")?.trim() || null,
    rewrite: inner(text, "rewrite") ?? null,
    blocks: [
      ...all(text, "replace").map(({ of, body }) => ({
        ...range(of.blocks),
        markdown: body,
      })),
      ...all(text, "insert").map(({ of, body }) => {
        const after = Number(of.after);
        if (!Number.isInteger(after) || after < 0)
          throw new FileError('Say where to insert, as in <insert after="3">');
        return { from: after, to: after, markdown: body };
      }),
      ...[
        ...text.matchAll(/<delete\s+blocks="([^"]*)"\s*(?:\/>|><\/delete>)/g),
      ].map((m) => ({ ...range(m[1]), markdown: null })),
    ],
    swaps: all(text, "swap").map(({ body }) => {
      const old = inner(body, "old");
      const neu = inner(body, "new");
      if (!old || neu === undefined)
        throw new FileError("A <swap> needs an <old> and a <new>");
      return { old, new: neu };
    }),
    operations: list?.length ? list : null,
  };
}
