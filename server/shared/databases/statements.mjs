/* Where each statement of a script begins and ends.

   HQ used to send a whole script to the database at once. Nobody could see how far it was,
   and when it failed, nobody could tell at which line, or what had already been changed. */

/** What a kind of database writes differently from the others. */
const SQL = {
  mysql: { backslash: true, hash: true, delimiter: true, code: /\/\*M?!/y },
  postgres: { dollar: true, nested: true },
  sqlite: { brackets: true },
};

const WORD = /[A-Za-z_]\w*/y;
const DELIMITER = /DELIMITER[ \t]+(\S+)[^\n]*/iy;
const DOLLAR = /\$(?:[A-Za-z_]\w*)?\$/y;
const AFTER_END = /\s+(IF|LOOP|REPEAT|WHILE|CASE)\b/iy;

/** What a CREATE makes that has statements of its own inside, each with a semicolon. */
const ROUTINES = new Set(["PROCEDURE", "FUNCTION", "TRIGGER", "EVENT"]);
/** The first word that says what is made. A table may well be called "event". */
const MADE = new Set([
  ...ROUTINES,
  ...["TABLE", "VIEW", "INDEX", "DATABASE", "SCHEMA", "USER", "ROLE", "TYPE"],
]);

const matchAt = (re, text, at) => {
  re.lastIndex = at;
  return re.exec(text);
};

/** The place after a quoted text that begins at `at`, or the end when it never closes. */
function afterQuoted(text, at, close, backslash) {
  for (let i = at + 1; i < text.length; i++) {
    if (backslash && text[i] === "\\") i++;
    else if (text[i] === close) {
      if (text[i + 1] !== close) return i + 1;
      i++;
    }
  }
  return text.length;
}

function afterComment(text, at, nested) {
  let open = 1;
  let i = at + 2;
  while (i < text.length) {
    if (text.startsWith("*/", i)) {
      i += 2;
      if (--open === 0) return i;
    } else if (nested && text.startsWith("/*", i)) {
      open++;
      i += 2;
    } else i++;
  }
  return text.length;
}

const afterLine = (text, at) => {
  const end = text.indexOf("\n", at);
  return end < 0 ? text.length : end;
};

/** The place after the blank or the comment at `at`, or null when something is there. */
function afterNothing(text, at, kind) {
  const c = text[at];
  if (/\s/.test(c)) return at + 1;
  if (kind.hash && c === "#") return afterLine(text, at);
  if (text.startsWith("--", at)) {
    // To MySQL `5--3` is a sum.
    if (!kind.hash || at + 2 >= text.length || /\s/.test(text[at + 2]))
      return afterLine(text, at);
  }
  if (text.startsWith("/*", at) && !(kind.code && matchAt(kind.code, text, at)))
    return afterComment(text, at, kind.nested);
  return null;
}

function* sqlStatements(text, kind) {
  let delimiter = ";";
  let i = 0;
  while (i < text.length) {
    const skipped = afterNothing(text, i, kind);
    if (skipped !== null) {
      i = skipped;
      continue;
    }
    const other = kind.delimiter && matchAt(DELIMITER, text, i);
    if (other) {
      delimiter = other[1];
      i += other[0].length;
      continue;
    }

    const from = i;
    let to = i;
    let words = 0;
    let creates = false;
    let made = null;
    /** How many BEGIN and CASE of a routine are open. */
    let depth = 0;
    while (i < text.length) {
      if (depth === 0 && text.startsWith(delimiter, i)) break;
      const blank = afterNothing(text, i, kind);
      if (blank !== null) {
        i = blank;
        continue;
      }
      const c = text[i];
      const tag =
        kind.dollar && !/\w/.test(text[i - 1] ?? "")
          ? matchAt(DOLLAR, text, i)
          : null;
      const word = matchAt(WORD, text, i);
      if (c === "'" || c === '"' || c === "`") {
        const escapes =
          c !== "`" &&
          (kind.backslash ||
            (kind.dollar &&
              c === "'" &&
              /(^|\W)e$/i.test(text.slice(i - 2, i))));
        i = afterQuoted(text, i, c, escapes);
      } else if (kind.brackets && c === "[") i = afterQuoted(text, i, "]");
      else if (tag) {
        const close = text.indexOf(tag[0], i + tag[0].length);
        i = close < 0 ? text.length : close + tag[0].length;
      } else if (text.startsWith("/*", i)) i = afterComment(text, i, false);
      else if (word) {
        const name = word[0].toUpperCase();
        if (words++ === 0) creates = name === "CREATE";
        if (creates && !made && MADE.has(name)) made = name;
        i += name.length;
        // With a delimiter of its own, a routine has its semicolons for itself.
        if (delimiter === ";" && ROUTINES.has(made)) {
          if (name === "BEGIN" || name === "CASE") depth++;
          const ends = name === "END" && matchAt(AFTER_END, text, i);
          // END IF ends an IF, which was never counted: it is also a function.
          if (name === "END" && (!ends || ends[1].toUpperCase() === "CASE"))
            depth = Math.max(0, depth - 1);
          if (ends) i += ends[0].length;
        }
      } else i++;
      to = i;
    }
    if (to > from) yield { from, to };
    i += delimiter.length;
  }
}

function* lines(text) {
  let from = 0;
  for (const line of text.split("\n")) {
    const command = line.trim();
    const at = from + line.indexOf(command);
    if (command && !command.startsWith("#"))
      yield { from: at, to: at + command.length };
    from += line.length + 1;
  }
}

/**
 * The statements of a script in order, each with where it is and the line it begins on.
 * Blank lines and comments before one do not belong to it.
 *
 * Redis has one command on each line. DynamoDB takes one command, over as many lines as
 * it likes. In SQL a semicolon ends a statement, unless it is in quotes, in a comment or
 * inside a procedure, function, trigger or event. MySQL's `DELIMITER` works as in its own
 * command line.
 */
export function splitStatements(engine, script) {
  const text = String(script ?? "");
  const found =
    engine === "redis"
      ? lines(text)
      : engine === "dynamodb"
        ? text.trim()
          ? [{ from: text.search(/\S/), to: text.trimEnd().length }]
          : []
        : sqlStatements(text, SQL[engine] ?? {});
  let line = 1;
  let seen = 0;
  return Array.from(found, ({ from, to }) => {
    for (; seen < from; seen++) if (text[seen] === "\n") line++;
    return { from, to, line, text: text.slice(from, to) };
  });
}
