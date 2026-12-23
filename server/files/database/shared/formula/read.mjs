/* Reads a formula into a tree. Written here, so that a formula can never be code: it
   can only do what functions.mjs offers. The language is Notion's, so formulas from
   there can be pasted. */

/** What is wrong with a formula, in words for the person who writes it. */
export class FormulaError extends Error {
  constructor(message, at = 0) {
    super(message);
    this.at = at;
  }
}

const MAX_DEPTH = 100;

const PATTERNS = [
  ["space", /\s+|\/\*[\s\S]*?\*\//y],
  ["number", /(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/iy],
  ["text", /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'/y],
  ["name", /[\p{L}_][\p{L}\p{N}_]*/uy],
  ["sign", /==|!=|>=|<=|&&|\|\||[-+*/%^<>=!?:(),.[\]]/y],
];
const ESCAPES = { n: "\n", t: "\t" };
export const unquote = (text) =>
  text.slice(1, -1).replace(/\\([\s\S])/g, (_, c) => ESCAPES[c] ?? c);

/** The words and signs of a formula, with where each is. */
export function tokensOf(text) {
  const out = [];
  let at = 0;
  while (at < text.length) {
    let found = null;
    for (const [kind, pattern] of PATTERNS) {
      pattern.lastIndex = at;
      const m = pattern.exec(text);
      if (!m) continue;
      found = { kind, text: m[0], from: at, to: at + m[0].length };
      break;
    }
    if (!found)
      throw new FormulaError(
        /["']/.test(text[at])
          ? "This text has no closing quote"
          : `"${text[at]}" has no meaning here`,
        at,
      );
    if (found.kind !== "space") out.push(found);
    at = found.to;
  }
  return out;
}

const WORDS = { and: "&&", or: "||", not: "!" };
/* The higher, the closer it holds together. */
const TWO_SIDED = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  "=": 3,
  ">": 4,
  ">=": 4,
  "<": 4,
  "<=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
  "^": 8,
};
const BEFORE_VALUE = 7;

/**
 * The tree of a formula. A node is one of
 *   { value }, { list }, { name }, { prop, of? }, { call, args },
 *   { sign, left, right }, { sign, right } or { when, then, otherwise },
 * each with `at`, where it starts.
 */
export function readFormula(text) {
  const tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  let i = 0;
  let depth = 0;
  const here = () => tokens[i];
  const place = () => here()?.from ?? text.length;
  const is = (sign) => here()?.kind === "sign" && here().text === sign;
  const take = (sign) => {
    if (!is(sign)) {
      const found = here();
      throw new FormulaError(
        found
          ? `Expected "${sign}" before "${found.text}"`
          : `"${sign}" is missing at the end`,
        place(),
      );
    }
    i += 1;
  };
  /** The sign here, also written as a word: "a and b". */
  const signHere = () => {
    const token = here();
    if (token?.kind === "sign") return token.text;
    // and(a, b) is a function.
    const word = token?.kind === "name" && WORDS[token.text];
    return word || null;
  };

  const list = (end) => {
    const items = [];
    while (!is(end)) {
      items.push(whole());
      if (!is(end)) take(",");
    }
    take(end);
    return items;
  };

  const call = (name, at, first) => {
    take("(");
    const args = list(")");
    if (name === "prop") {
      if (args.length !== 1 || typeof args[0].value !== "string")
        throw new FormulaError('Write prop("Name of the column")', at);
      return { prop: args[0].value, ...(first && { of: first }), at };
    }
    return { call: name, args: first ? [first, ...args] : args, at };
  };

  const one = () => {
    const token = here();
    if (!token)
      throw new FormulaError("Something is missing at the end", place());
    const { from: at } = token;
    const sign = signHere();
    const isCall =
      token.kind === "name" &&
      tokens[i + 1]?.kind === "sign" &&
      tokens[i + 1].text === "(";
    if ((sign === "-" || sign === "!") && !(token.kind === "name" && isCall)) {
      i += 1;
      return { sign, right: level(BEFORE_VALUE), at };
    }
    i += 1;
    if (token.kind === "number") return { value: Number(token.text), at };
    if (token.kind === "text") return { value: unquote(token.text), at };
    if (token.kind === "name") {
      if (isCall) return call(token.text, at);
      if (token.text === "true" || token.text === "false")
        return { value: token.text === "true", at };
      return { name: token.text, at };
    }
    if (token.text === "(") {
      const inside = whole();
      take(")");
      return inside;
    }
    if (token.text === "[") return { list: list("]"), at };
    throw new FormulaError(`"${token.text}" cannot be here`, at);
  };

  /** Also "a.f(b)", which is f(a, b). */
  const chain = () => {
    let node = one();
    while (is(".")) {
      i += 1;
      const token = here();
      if (token?.kind !== "name")
        throw new FormulaError(
          "The name of a function belongs after the dot",
          place(),
        );
      i += 1;
      node = is("(")
        ? call(token.text, token.from, node)
        : { call: token.text, args: [node], at: token.from };
    }
    return node;
  };

  const level = (lowest) => {
    depth += 1;
    if (depth > MAX_DEPTH)
      throw new FormulaError("This is nested too deep", place());
    let left = chain();
    for (;;) {
      const sign = signHere();
      const holds = TWO_SIDED[sign];
      if (!holds || holds < lowest) {
        depth -= 1;
        return left;
      }
      const { from: at } = here();
      i += 1;
      // 2^3^2 is 2^(3^2), everything else goes from left to right.
      const right = level(sign === "^" ? holds : holds + 1);
      left = { sign: sign === "=" ? "==" : sign, left, right, at };
    }
  };

  const whole = () => {
    const node = level(1);
    if (!is("?")) return node;
    i += 1;
    const then = whole();
    take(":");
    return { when: node, then, otherwise: whole(), at: node.at };
  };

  const tree = whole();
  if (here())
    throw new FormulaError(`"${here().text}" is one too many`, place());
  return tree;
}

/** Everything a formula is made of, itself first. */
export function* partsOf(node) {
  if (!node) return;
  yield node;
  for (const child of childrenOf(node)) yield* partsOf(child);
}

export const childrenOf = (node) => [
  ...["of", "left", "right", "when", "then", "otherwise"]
    .map((key) => node[key])
    .filter(Boolean),
  ...(node.args ?? []),
  ...(node.list ?? []),
];
