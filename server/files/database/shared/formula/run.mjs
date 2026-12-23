import { asDate, dayText } from "../dates.mjs";
import { lookUp, said, treeOf, unknownName } from "./check.mjs";
import { FUNCTIONS, SPECIAL } from "./functions.mjs";
import { FormulaError } from "./read.mjs";
import { asList, asNumber, isDate, isNothing, long } from "./values.mjs";

/* Works out formulas. Each cell has a limit on how much it may do, so that no formula
   can stop HQ, in a browser or on the server. */

const MAX_STEPS = 50_000;
/** How much all steps together may hold. A short formula can double a list or a text
    with every step, and would fill the memory long before it runs out of steps. */
const MAX_SIZE = 2_000_000;

/** A letter counts far less than something in a list. */
const sizeOf = (v) => {
  if (typeof v === "string") return v.length / 16;
  return Array.isArray(v) ? v.reduce((n, x) => n + 1 + sizeOf(x), 0) : 0;
};

const plain = (v) => {
  if (isDate(v))
    return `${asDate(v.start).getTime()}:${v.end ? asDate(v.end).getTime() : ""}`;
  if (Array.isArray(v)) return v.map(plain).join("\n");
  if (v?.person) return `person:${v.person}`;
  if (v?.row) return `row:${v.row}`;
  return v ?? "";
};

/** Smaller first, for sorting and for ">". Empty comes first. */
export function compareValues(a, b) {
  const one = isDate(a) ? asDate(a.start).getTime() : a;
  const two = isDate(b) ? asDate(b.start).getTime() : b;
  if (typeof one === "string" && typeof two === "string")
    return one.localeCompare(two, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  if (typeof one === "number" && typeof two === "number") return one - two;
  if (typeof one === "string" || typeof two === "string")
    return String(one ?? "").localeCompare(String(two ?? ""));
  return asNumber(one) - asNumber(two);
}

/**
 * @param text the formula
 * @param of what it is about: `prop(name)` gives a column of this row, `propOf(row,
 *   name)` a column of another row, `text(value)` writes a value as people read it,
 *   `now` the time, `locale` the reader's and `allowance.left` how much all formulas
 *   that share it may still do, which goes down
 * @returns the result, or `{ problem }` in words
 */
export function runFormula(text, of) {
  const { node, problem } = treeOf(text);
  if (problem) return { problem };
  if (!node) return null;
  let steps = 0;
  let size = 0;
  const helpers = {
    ...of,
    today: dayText(new Date(of.now)),
    same: (a, b) => {
      // In a cell with one tag, that tag is what the cell says.
      const [x, y] = [a, b].map((v) =>
        Array.isArray(v) && v.length === 1 ? v[0] : v,
      );
      return (
        plain(x) === plain(y) ||
        (typeof x !== typeof y && of.text(x) === of.text(y))
      );
    },
    compare: compareValues,
    divide: (a, b) => (asNumber(b) === 0 ? null : asNumber(a) / asNumber(b)),
  };

  const forEach = (listNode, each, names, use) => {
    const list = asList(value(listNode, names));
    for (const [index, current] of list.entries()) {
      const stop = use(
        value(each, { ...names, current, index }),
        current,
        index,
      );
      if (stop) return;
    }
  };

  const special = {
    if: ([when, then, otherwise], names) =>
      value(isNothing(value(when, names)) ? otherwise : then, names),
    ifs: (args, names) => {
      for (let i = 0; i + 1 < args.length; i += 2)
        if (!isNothing(value(args[i], names))) return value(args[i + 1], names);
      return args.length % 2 ? value(args.at(-1), names) : null;
    },
    and: (args, names) => args.every((a) => !isNothing(value(a, names))),
    or: (args, names) => args.some((a) => !isNothing(value(a, names))),
    let: (args, names) => special.lets(args, names),
    lets: (args, names) => {
      let known = names;
      for (let i = 0; i + 1 < args.length; i += 2) {
        if (!args[i].name)
          throw new FormulaError("A name is needed here", args[i].at);
        known = { ...known, [args[i].name]: value(args[i + 1], known) };
      }
      return value(args.at(-1), known);
    },
    map: ([list, each], names) => {
      const out = [];
      forEach(list, each, names, (v) => {
        out.push(v);
      });
      return out;
    },
    filter: ([list, each], names) => {
      const out = [];
      forEach(list, each, names, (v, current) => {
        if (!isNothing(v)) out.push(current);
      });
      return out;
    },
    find: (args, names) => special.filter(args, names)[0] ?? null,
    findIndex: ([list, each], names) => {
      let found = -1;
      forEach(list, each, names, (v, _current, index) => {
        if (isNothing(v)) return false;
        found = index;
        return true;
      });
      return found;
    },
    some: (args, names) => special.findIndex(args, names) >= 0,
    every: ([list, each], names) => {
      let all = true;
      forEach(list, each, names, (v) => {
        all = !isNothing(v);
        return !all;
      });
      return all;
    },
    count: (args, names) =>
      args.length === 1
        ? asList(value(args[0], names)).length
        : special.filter(args, names).length,
  };

  const signs = {
    "+": (a, b) => {
      const words = (v) =>
        typeof v === "string" ||
        Array.isArray(v) ||
        isDate(v) ||
        v?.person ||
        v?.row;
      return words(a) || words(b)
        ? long(of.text(a) + of.text(b))
        : asNumber(a) + asNumber(b);
    },
    "-": (a, b) => asNumber(a) - asNumber(b),
    "*": (a, b) => asNumber(a) * asNumber(b),
    "/": (a, b) => helpers.divide(a, b),
    "%": (a, b) => (asNumber(b) === 0 ? null : asNumber(a) % asNumber(b)),
    "^": (a, b) => asNumber(a) ** asNumber(b),
    "==": (a, b) => helpers.same(a, b),
    "!=": (a, b) => !helpers.same(a, b),
    ">": (a, b) => compareValues(a, b) > 0,
    ">=": (a, b) => compareValues(a, b) >= 0,
    "<": (a, b) => compareValues(a, b) < 0,
    "<=": (a, b) => compareValues(a, b) <= 0,
  };

  const value = (n, names) => {
    steps += 1;
    const out = steps > MAX_STEPS ? null : worked(n, names);
    size += sizeOf(out);
    if (steps > MAX_STEPS || size > MAX_SIZE)
      throw new FormulaError("This formula does too much", n.at);
    if (of.allowance) {
      of.allowance.left -= 1 + sizeOf(out);
      if (of.allowance.left < 0)
        throw new FormulaError("There is too much to work out here");
    }
    return out;
  };

  const worked = (n, names) => {
    if ("value" in n) return n.value;
    if (n.list) return n.list.map((v) => value(v, names));
    if (n.when) return special.if([n.when, n.then, n.otherwise], names);
    if (n.prop !== undefined) {
      if (!n.of) return of.prop(n.prop);
      const rows = asList(value(n.of, names)).filter((r) => r?.row);
      const values = rows.map((r) => of.propOf(r, n.prop));
      return values.length > 1 ? values : (values[0] ?? null);
    }
    if (n.sign && !n.left) {
      const right = value(n.right, names);
      return n.sign === "!" ? isNothing(right) : -asNumber(right);
    }
    if (n.sign === "&&") return special.and([n.left, n.right], names);
    if (n.sign === "||") return special.or([n.left, n.right], names);
    if (n.sign)
      return signs[n.sign](value(n.left, names), value(n.right, names));
    if (n.call) {
      if (Object.hasOwn(SPECIAL, n.call)) return special[n.call](n.args, names);
      return FUNCTIONS[n.call].run(
        helpers,
        ...n.args.map((a) => value(a, names)),
      );
    }
    if (Object.hasOwn(names, n.name)) return names[n.name];
    throw unknownName(n);
  };

  try {
    const result = value(node, {});
    return typeof result === "number" && !Number.isFinite(result)
      ? null
      : (result ?? null);
  } catch (err) {
    return { problem: said(err) };
  }
}

/**
 * What a formula gives, without a row: "text", "number", "date", "checkbox", "list" or
 * "any". Decides how its column can be filtered, sorted and added up.
 *
 * @param kindOf what a column holds, by the name in the formula
 */
export function formulaKind(text, kindOf) {
  const { node } = treeOf(text);
  if (!node) return "any";
  const kind = (n, names) => {
    if ("value" in n)
      return { string: "text", number: "number", boolean: "checkbox" }[
        typeof n.value
      ];
    if (n.list) return "list";
    if (n.when) return both(kind(n.then, names), kind(n.otherwise, names));
    if (n.prop !== undefined) return n.of ? "any" : kindOf(n.prop);
    if (n.sign === "+") {
      const sides = [kind(n.left, names), kind(n.right, names)];
      if (sides.every((s) => s === "number" || s === "checkbox"))
        return "number";
      return sides.includes("any") ? "any" : "text";
    }
    if (n.sign) return "-*/%^".includes(n.sign) ? "number" : "checkbox";
    if (n.name) return Object.hasOwn(names, n.name) ? names[n.name] : "any";
    if (n.call === "if")
      return both(kind(n.args[1], names), kind(n.args[2], names));
    if (n.call === "ifs")
      return n.args
        .filter(
          (_, i) =>
            i % 2 === 1 || (i === n.args.length - 1 && n.args.length % 2),
        )
        .map((a) => kind(a, names))
        .reduce(both);
    if (n.call === "let" || n.call === "lets") {
      const known = { ...names };
      for (let i = 0; i + 1 < n.args.length; i += 2)
        if (n.args[i].name) known[n.args[i].name] = kind(n.args[i + 1], known);
      return kind(n.args.at(-1), known);
    }
    const { gives } = lookUp(n.call);
    return gives === "same" ? kind(n.args[0], names) : gives;
  };
  return kind(node, {});
}
const both = (a, b) => (a === b ? a : "any");
