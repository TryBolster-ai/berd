import { FormulaError, tokensOf, unquote } from "./read.mjs";

/* A formula names columns as people see them, prop("Price"), and is kept with their
   ids, prop("#k3j9x2ab"), so that it goes on working when a column gets a new name.
   Columns of other databases, as in prop("Tasks").map(current.prop("Hours")), keep
   their names: which database is meant is only known while it is worked out. */

/** Every prop("...") that is about this database, with the token of its name. */
function* ownColumns(text) {
  const tokens = tokensOf(text);
  for (const [i, token] of tokens.entries())
    if (
      token.kind === "name" &&
      token.text === "prop" &&
      tokens[i + 1]?.text === "(" &&
      tokens[i + 2]?.kind === "text" &&
      tokens[i - 1]?.text !== "."
    )
      yield tokens[i + 2];
}

const swap = (text, rename) => {
  let out = "";
  let at = 0;
  for (const token of ownColumns(text)) {
    const name = rename(unquote(token.text), token);
    if (name === null) continue;
    out += `${text.slice(at, token.from)}${JSON.stringify(name)}`;
    at = token.to;
  }
  return out + text.slice(at);
};

/** As it is kept. Throws when a column does not exist. */
export const toKept = (text, columns) =>
  swap(text, (name, token) => {
    if (name.startsWith("#") && columns.some((c) => `#${c.id}` === name))
      return null;
    const column =
      columns.find((c) => c.name === name) ??
      columns.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    if (!column)
      throw new FormulaError(`There is no column "${name}"`, token.from);
    return `#${column.id}`;
  });

/** As people see it. A column that was deleted shows as such. */
export const toShown = (kept, columns) => {
  try {
    return swap(kept, (name) =>
      name.startsWith("#")
        ? (columns.find((c) => `#${c.id}` === name)?.name ?? "Deleted column")
        : null,
    );
  } catch {
    return kept;
  }
};
