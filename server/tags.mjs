/* What a model answers with. Tags and not JSON, so text arrives as it is meant to
   be: models slip on quotes and line breaks inside JSON strings. It also works the
   same with every model provider. */

/** What is in the first of a tag, or undefined without one. */
export const inner = (text, tag) =>
  text.match(new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`))?.[1];

/** Every one of a tag, as `{ of, body }` with its attributes in `of`. */
export const all = (text, tag) =>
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
