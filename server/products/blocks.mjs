const plainText = (value) =>
  value
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&amp;", "&");

const readAttributes = (text) =>
  Object.fromEntries(
    [...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [
      name,
      plainText(value),
    ]),
  );

/**
 * The tagged blocks in a model's answer, in order: `<edit path="a">…</edit>` and
 * `<read path="a"/>`. Tagged blocks and not JSON or tool calls, so that code arrives
 * as code and every AI provider can be used.
 *
 * What is inside a block is never read as another block. A file may well contain the
 * same tags, and a pretended `<edit>` in it must stay text.
 *
 * A block that was never closed has `open: true`. The answer was cut off there, and
 * half a file must not be taken for a whole one.
 */
export function readBlocks(text, tags) {
  const opening = new RegExp(
    `<(${tags.join("|")})((?:\\s+[\\w-]+="[^"]*")*)\\s*(/?)>`,
    "g",
  );
  const found = [];
  for (let match = opening.exec(text); match; match = opening.exec(text)) {
    const [all, tag, attributes, closed] = match;
    const block = { tag, attrs: readAttributes(attributes), body: "" };
    if (!closed) {
      const start = match.index + all.length;
      const end = text.indexOf(`</${tag}>`, start);
      if (end < 0) {
        found.push({ ...block, body: text.slice(start), open: true });
        break;
      }
      // The line breaks beside the tags belong to the tags.
      block.body = text.slice(start, end).replace(/^\r?\n|\r?\n$/g, "");
      opening.lastIndex = end + tag.length + 3;
    }
    found.push(block);
  }
  return found;
}

/** The text of the first such block, or "". */
export const blockText = (text, tag) =>
  readBlocks(text, [tag])[0]?.body.trim() ?? "";

/** A title for a chat message, which is shown as Markdown. Titles can be a customer's,
    and a link or heading in one would look as if HQ or the product manager wrote it. */
export const inChat = (title) =>
  title
    .replace(/\s+/g, " ")
    // An address becomes a link by itself.
    .replace(/\bhttps?:\/\/|\bwww\./gi, "")
    .replace(/[\\`*_[\]<>#~|!]/g, "\\$&");

/** Ends with a full stop, so that another sentence can follow what somebody wrote. */
export const sentence = (words) =>
  /[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`;

/** Text for a prompt that somebody outside the company may have written. It cannot
    close the block it stands in and go on as instructions. */
export const quoted = (text) =>
  String(text ?? "")
    .replaceAll("<", "‹")
    .replaceAll(">", "›");
