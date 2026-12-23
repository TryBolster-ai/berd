/* How blocks that Markdown has no form for are written in it, such as callouts:

     :::callout{tone="info"}        ::bookmark{url="https://..."}
     Text in it
     :::

   This is the syntax of remark-directive, so other tools can read it too. Agents
   read and write pages in this form, and downloads and the company brain use it. */

const encode = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/\n/g, "&#10;");
const decode = (text) =>
  text
    .replace(/&#10;/g, "\n")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

const ATTRS = String.raw`(?:[ \t]*\{((?:[^"}\n]|"[^"\n]*")*)\})?`;
/* Up to the last bracket on the line, because the label can have links in it. */
const LABEL = String.raw`(?:\[(.*)\])?`;

const writeAttrs = (attrs, keys) => {
  const set = keys
    .filter((k) => attrs?.[k] != null && attrs[k] !== "")
    .map((k) => `${k}="${encode(attrs[k])}"`);
  return set.length ? `{${set.join(" ")}}` : "";
};
const readAttrs = (text = "", keys) =>
  Object.fromEntries(
    [...text.matchAll(/([\w-]+)="([^"]*)"/g)]
      .filter(([, key]) => keys.includes(key))
      .map(([, key, value]) => [key, decode(value)]),
  );

/**
 * The page up to its next empty line. The Markdown parser asks every kind of block
 * about the whole rest of the page at every paragraph, which made long pages take
 * minutes (tiptap#8458). A block can only begin before the next empty line.
 */
export const paragraphOf = (text) => {
  const end = text.indexOf("\n\n");
  return end < 0 ? text : text.slice(0, end + 1);
};
/* The parser cuts off the first letter before it asks, so "^" would also match in
   the middle of a line. */
const startsLine = (pattern) => (text) => {
  const at = paragraphOf(text).search(pattern);
  return at < 0 ? -1 : at + 1;
};

/** A block with nothing in it but its settings: `::name{key="value"}`. */
export function leafDirective(name, keys, node = name) {
  const whole = new RegExp(`^::${name}(?![\\w-])${ATTRS}[ \\t]*(?:\\n+|$)`);
  return {
    markdownTokenizer: {
      name: node,
      level: "block",
      start: startsLine(new RegExp(`\\n::${name}(?![\\w-])`)),
      tokenize(text) {
        const found = whole.exec(text);
        return found
          ? {
              type: node,
              raw: found[0],
              attributes: readAttrs(found[1], keys),
            }
          : undefined;
      },
    },
    parseMarkdown: (token, h) => h.createNode(node, token.attributes),
    renderMarkdown: (n) => `::${name}${writeAttrs(n.attrs, keys)}`,
  };
}

/** The fence is longer than any in it, so it is always clear which one ends what. */
export function wrap(head, body) {
  const longest = Math.max(
    2,
    ...[...body.matchAll(/^(:{3,})/gm)].map((m) => m[1].length),
  );
  const fence = ":".repeat(longest + 1);
  return `${fence}${head}\n\n${body}\n\n${fence}`;
}

/** Reads one container. Also takes fences of one length inside each other, which is
    how language models write them, and skips fences shown in code. */
function readContainer(text, name) {
  const open = new RegExp(
    `^(:{3,})${name}(?![\\w-])${LABEL}${ATTRS}[ \\t]*\\n`,
  ).exec(text);
  if (!open) return null;
  const size = open[1].length;
  let at = open[0].length;
  let depth = 1;
  let code = null;
  for (const line of text.slice(at).split("\n")) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (code) {
      if (
        fence?.[0] === code[0] &&
        fence.length >= code.length &&
        line.trim() === fence
      )
        code = null;
    } else if (fence) code = fence;
    else {
      const colons = /^(:{3,})[ \t]*([\w-]*)/.exec(line);
      if (colons?.[1].length === size) depth += colons[2] ? 1 : -1;
      if (depth === 0)
        return {
          raw: text.slice(0, at + line.length),
          label: open[2],
          attributes: open[3],
          body: text.slice(open[0].length, at).replace(/^\n+|\s+$/g, ""),
        };
    }
    at += line.length + 1;
  }
  return null;
}

/**
 * A block with other blocks in it.
 *
 * @param only the one kind of block it can hold, when there is only one
 */
export function containerDirective(name, { keys = [], only, parse, render }) {
  return {
    markdownTokenizer: {
      name,
      level: "block",
      start: startsLine(new RegExp(`\\n:{3,}${name}(?![\\w-])`)),
      tokenize(text, _tokens, lexer) {
        const found = readContainer(text, name);
        if (!found) return undefined;
        return {
          type: name,
          raw: found.raw,
          attributes: readAttrs(found.attributes, keys),
          label:
            found.label === undefined
              ? undefined
              : lexer.inlineTokens(found.label),
          // In a list item the parser gives bare text where a paragraph is meant.
          tokens: lexer
            .blockTokens(found.body)
            .map((t) => (t.type === "text" ? { ...t, type: "paragraph" } : t)),
        };
      },
    },
    parseMarkdown:
      parse ??
      ((token, h) => {
        const inside = only
          ? // Empty lines between columns are there to read it, not text.
            h.parseChildren(token.tokens ?? []).filter((n) => n.type === only)
          : h.parseBlockChildren(token.tokens ?? []);
        return h.createNode(
          name,
          token.attributes,
          inside.length || only ? inside : [{ type: "paragraph" }],
        );
      }),
    renderMarkdown:
      render ??
      ((node, h) =>
        wrap(
          name + writeAttrs(node.attrs, keys),
          h.renderChildren(node.content ?? [], "\n\n"),
        )),
  };
}

export { writeAttrs };
