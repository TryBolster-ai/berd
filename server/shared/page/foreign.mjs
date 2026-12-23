/* Markdown from elsewhere, such as Notion, GitHub and language models, written the way
   pages write it. Only the parts that would be read wrongly are changed. */

const FENCE = /^(`{3,}|~{3,})/;
const ITEM = /^(?:[-*+]|\d{1,9}[.)])(?=\s|$)/;
const TAB = 4;

/** How far a line is indented, counting a tab as the way to the next fourth column. */
function split(line) {
  let column = 0;
  let i = 0;
  for (; line[i] === " " || line[i] === "\t"; i++)
    column += line[i] === "\t" ? TAB - (column % TAB) : 1;
  return [column, line.slice(i)];
}

/** `lines` of code keep their own indentation, less what the list around them has. */
const unindent = (line, columns) => {
  const [column, text] = split(line);
  return text && " ".repeat(Math.max(0, column - columns)) + text;
};

/**
 * Lists with everything in an item indented as far as its text and no further. Many
 * tools indent by four spaces, and the parser lost levels when they did.
 */
export function tidyLists(markdown) {
  const out = [];
  /* The items around the current line. `from` is the column of its marker, `text` where
     its text starts, `inner` where the lines in it start as they were written, and `to`
     where they go. */
  const items = [];
  let code = null;
  let afterEmpty = false;
  for (const line of markdown.split("\n")) {
    const [column, text] = split(line);
    if (code) {
      out.push(" ".repeat(text ? code.to : 0) + unindent(line, code.from));
      if (text.startsWith(code.fence) && !text.replace(/[`~]+\s*$/, ""))
        code = null;
      continue;
    }
    if (!text) {
      out.push("");
      afterEmpty = true;
      continue;
    }
    const marker = ITEM.exec(text)?.[0];
    // Without an empty line or a marker it goes on with the text above.
    while (
      items.length > 0 &&
      column <= items.at(-1).from &&
      (marker || afterEmpty || FENCE.test(text) || items.length > 1)
    )
      items.pop();
    const around = items.at(-1);
    let extra = column;
    if (around) {
      const isCode = afterEmpty && !marker && column >= around.text + 4;
      around.inner ??= isCode ? around.text : column;
      extra = Math.max(0, column - around.inner);
    }
    // A line in a list that is indented a little more is still in the same place.
    if (marker && extra < 4) extra = around ? 0 : extra;
    const to = (around?.to ?? 0) + extra;
    if (extra < 4) {
      const fence = FENCE.exec(text)?.[1];
      if (fence) code = { fence, from: column, to };
      else if (marker) {
        const space = /^\s*/.exec(text.slice(marker.length))[0].length;
        const width = marker.length + (space > 4 ? 1 : Math.max(1, space));
        // The parser counts "1." as one letter, so code in it gained a space each time.
        const inside = /^\d/.test(marker) ? marker.length : width;
        items.push({ from: column, text: column + width, to: to + inside });
      }
    }
    out.push(" ".repeat(to) + text);
    afterEmpty = false;
  }
  return out.join("\n");
}

/** Changes the text and leaves what is shown as code alone. */
export function outsideCode(markdown, change) {
  const parts = [];
  let text = [];
  let fence = null;
  const end = () => {
    if (text.length)
      parts.push(fence ? text.join("\n") : change(text.join("\n")));
    text = [];
  };
  for (const line of markdown.split("\n")) {
    const mark = FENCE.exec(line.trimStart())?.[1];
    if (!fence && mark) {
      end();
      fence = mark;
      text.push(line);
    } else if (fence && mark?.startsWith(fence) && line.trim() === mark) {
      text.push(line);
      end();
      fence = null;
    } else text.push(line);
  }
  end();
  return parts.join("\n");
}

const DETAILS =
  /^([ \t]*)<details(?:\s[^>]*)?>\s*(?:<summary>([\s\S]*?)<\/summary>)?[ \t]*\n?/gim;
const ASIDE =
  // biome-ignore lint/suspicious/noMisleadingCharacterClass: an emoji can be several
  /^([ \t]*)<aside>[ \t]*\n*[ \t]*(\p{Extended_Pictographic}[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]*)?[ \t]*/gimu;
const ENDS = /^([ \t]*)<\/(?:details|aside)>[ \t]*$/gim;

/** Toggles and callouts written in HTML, as GitHub and Notion do. */
export const readHtmlBlocks = (markdown) =>
  /<(?:details|aside)/i.test(markdown)
    ? outsideCode(markdown, (text) =>
        text
          .replace(
            DETAILS,
            (_, space, title = "") =>
              `${space}:::details[${title.replace(/\s+/g, " ").trim()}]\n\n`,
          )
          .replace(
            ASIDE,
            (_, space, icon) =>
              `${space}:::callout${icon ? `{icon="${icon}"}` : ""}\n\n${space}`,
          )
          .replace(ENDS, "\n$1:::\n"),
      )
    : markdown;
