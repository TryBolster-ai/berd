/* A database as text: a table of its rows, for search, agents and Markdown. */

/** Search needs every word. For Markdown a table has to stay one. */
const MAX_ROWS = 5_000;

const cell = (text) => text.replace(/\s*\n\s*/g, "<br>").replace(/\|/g, "\\|");

/** @param rows those to show, in their order */
export function toMarkdown(columns, rows, world) {
  const lines = [
    columns.map((c) => cell(c.name)),
    columns.map(() => "---"),
    ...rows
      .slice(0, MAX_ROWS)
      .map((row) => columns.map((c) => cell(world.text(row, c)))),
  ].map((cells) => `| ${cells.join(" | ")} |`);
  const left = rows.length - MAX_ROWS;
  return left > 0
    ? `${lines.join("\n")}\n\n${left} more rows`
    : lines.join("\n");
}

/** The words a search should find, one row on each line. */
export const toWords = (columns, rows, world) =>
  [
    columns.map((c) => c.name).join(" · "),
    ...rows.map((row) =>
      columns
        .map((c) => world.text(row, c))
        .filter(Boolean)
        .join(" · "),
    ),
  ].join("\n");
