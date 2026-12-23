import { FUNCTIONS, SPECIAL } from "./functions.mjs";
import { childrenOf, FormulaError, partsOf, readFormula } from "./read.mjs";

/* Finds the mistakes in a formula that can be found without a row, so that whoever
   writes it sees them at once. */

const kept = new Map();
/** The tree of a formula, or `{ problem }`. Read once for all rows. */
export function treeOf(text) {
  let tree = kept.get(text);
  if (tree) return tree;
  try {
    tree = { node: readFormula(text) };
    if (tree.node) {
      check(tree.node);
      checkNames(tree.node, []);
    }
  } catch (err) {
    tree = { problem: said(err), at: err.at ?? 0 };
  }
  if (kept.size > 500) kept.clear();
  kept.set(text, tree);
  return tree;
}

export const said = (err) =>
  err instanceof FormulaError ? err.message : "This formula is too long";

/** Mistakes that can be found without a row. */
function check(tree) {
  for (const node of partsOf(tree)) {
    if (!node.call) continue;
    const known = lookUp(node.call);
    if (!known)
      throw new FormulaError(`There is no function "${node.call}"`, node.at);
    const [least, most] = known.takes;
    const n = node.args.length;
    if (n < least || n > most)
      throw new FormulaError(
        `${node.call}() takes ${least === most ? least : `${least} to ${most}`} ${most === 1 ? "value" : "values"} and not ${n}`,
        node.at,
      );
  }
}
/** Names only mean something inside let() and what goes through a list. Everywhere else
    one is most likely a column that was written without prop(). */
function checkNames(node, known) {
  if (node.name !== undefined && !node.call) {
    if (!known.includes(node.name)) throw unknownName(node);
    return;
  }
  if (node.call === "let" || node.call === "lets") {
    let inside = known;
    for (let i = 0; i + 1 < node.args.length; i += 2) {
      checkNames(node.args[i + 1], inside);
      if (node.args[i].name) inside = [...inside, node.args[i].name];
    }
    checkNames(node.args.at(-1), inside);
    return;
  }
  if (THROUGH_LISTS.has(node.call) && node.args.length > 1) {
    checkNames(node.args[0], known);
    checkNames(node.args[1], [...known, "current", "index"]);
    return;
  }
  for (const part of childrenOf(node)) checkNames(part, known);
}
const THROUGH_LISTS = new Set([
  "map",
  "filter",
  "find",
  "findIndex",
  "some",
  "every",
  "count",
]);
export const unknownName = ({ name, at }) =>
  new FormulaError(
    `"${name}" is not known here. For a column, write prop("${name}")`,
    at,
  );

/** What a formula can call by this name, or null. */
export const lookUp = (name) =>
  Object.hasOwn(SPECIAL, name)
    ? SPECIAL[name]
    : Object.hasOwn(FUNCTIONS, name)
      ? FUNCTIONS[name]
      : null;
