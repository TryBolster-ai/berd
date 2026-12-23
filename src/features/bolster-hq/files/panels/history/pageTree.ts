/* A page's content, as the server keeps it, made ready to compare. */

export interface PageMark {
  type: string;
  attrs?: Record<string, unknown>;
}
export interface PageNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PageNode[];
  marks?: PageMark[];
  text?: string;
}
/** [number of letters, person] for each run of text. See server/files/blame.mjs. */
export type Blame = [number, string | null][][];

/** A stretch of text that looks the same all through. */
export interface Part {
  text: string;
  marks: PageMark[];
}
/** A word, the space between two, or something in the text that is not text. */
export interface Token {
  text: string;
  parts: Part[];
  /** A line break, a mention or a picture. */
  atom?: PageNode;
  /** Who typed each letter. Empty when nobody knows. */
  writers: (string | null)[];
}
export interface Block {
  type: string;
  attrs: Record<string, unknown>;
  /** The words, for a block that holds text. */
  tokens: Token[] | null;
  children: Block[];
  /** Stays the same when a block moves. Pages from before there were ids have none. */
  id: string | null;
  /** What kind it is and how it looks, whatever is in it. */
  look: string;
  /** The same for two blocks that look and read the same. */
  print: string;
  text: string;
}

/* A block without text says nothing about which kind it is, so these are named.
   Any other block with text in it is found by that text. */
const HOLDS_TEXT = new Set([
  "paragraph",
  "heading",
  "codeBlock",
  "detailsSummary",
]);
/* About how the editor keeps a block, not about what is on the page. */
const NOT_SEEN = new Set(["blockId", "colwidth"]);
/* A comment is no change to the text it is on. */
const NOT_A_LOOK = new Set(["comment", "commentThread"]);

const TOKENS = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|\s+|[^\s\p{L}\p{N}]/gu;

const seen = (attrs: Record<string, unknown> = {}) =>
  Object.fromEntries(
    Object.entries(attrs)
      .filter(([k, v]) => !NOT_SEEN.has(k) && v !== null && v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  );

const looks = (marks: PageMark[] = []) =>
  marks
    .filter((m) => !NOT_A_LOOK.has(m.type))
    .map((m) => ({ type: m.type, attrs: seen(m.attrs) }))
    .sort((a, b) => a.type.localeCompare(b.type));

/** The same for two stretches of text that look the same. */
export const lookOf = (parts: Part[]) =>
  JSON.stringify(parts.map((p) => [p.text.length, p.marks]));

/**
 * @param blame leave it out for a page whose writers do not matter
 */
export function readTree(doc: PageNode, blame?: Blame | null): Block[] {
  // One long list, because the page and its blame may cut the same text into
  // different pieces.
  const writers = (blame ?? []).flatMap((run) =>
    run.flatMap(([length, who]) => Array<string | null>(length).fill(who)),
  );
  let at = 0;

  const readText = (nodes: PageNode[]): Token[] => {
    const tokens: Token[] = [];
    let run: Part[] = [];
    const endRun = () => {
      const text = run.map((p) => p.text).join("");
      let from = 0;
      for (const [word] of text.matchAll(TOKENS)) {
        tokens.push({
          text: word,
          parts: cut(run, from, from + word.length),
          writers: writers.slice(at + from, at + from + word.length),
        });
        from += word.length;
      }
      at += text.length;
      run = [];
    };
    for (const node of nodes) {
      if (node.text !== undefined) {
        run = joined([...run, { text: node.text, marks: looks(node.marks) }]);
        continue;
      }
      endRun();
      tokens.push({
        text: JSON.stringify([node.type, seen(node.attrs)]),
        parts: [],
        atom: node,
        writers: [],
      });
    }
    endRun();
    return tokens;
  };

  const read = (node: PageNode): Block => {
    const content = node.content ?? [];
    const holdsText =
      HOLDS_TEXT.has(node.type) || content.some((c) => c.text !== undefined);
    const tokens = holdsText ? readText(content) : null;
    const children = holdsText ? [] : content.map(read);
    const attrs = node.attrs ?? {};
    const id = attrs.blockId;
    const look = JSON.stringify([node.type, seen(attrs)]);
    return {
      type: node.type,
      attrs,
      tokens,
      children,
      id: typeof id === "string" && id ? id : null,
      look,
      print: JSON.stringify([
        look,
        tokens?.map((t) => [t.text, t.parts.map((p) => p.marks)]) ?? null,
        children.map((c) => c.print),
      ]),
      text:
        tokens?.map((t) => (t.atom ? " " : t.text)).join("") ??
        children.map((c) => c.text).join("\n"),
    };
  };

  const blocks = (doc.content ?? []).map(read);
  // Counted differently, so it would name the wrong people.
  if (writers.length !== at)
    for (const token of tokensIn(blocks)) token.writers = [];
  return blocks;
}

const tokensIn = (blocks: Block[]): Token[] =>
  blocks.flatMap((b) => b.tokens ?? tokensIn(b.children));

export const sameLook = (a: PageMark[], b: PageMark[]) =>
  JSON.stringify(a) === JSON.stringify(b);

/** A comment on half a sentence cuts it in two that look the same. */
function joined(parts: Part[]): Part[] {
  const last = parts.at(-1);
  const before = parts.at(-2);
  return last && before && sameLook(last.marks, before.marks)
    ? [...parts.slice(0, -2), { ...before, text: before.text + last.text }]
    : parts;
}

/** The part of some text between two places in it. */
function cut(parts: Part[], from: number, to: number): Part[] {
  const out: Part[] = [];
  let at = 0;
  for (const part of parts) {
    const text = part.text.slice(Math.max(0, from - at), Math.max(0, to - at));
    if (text) out.push({ text, marks: part.marks });
    at += part.text.length;
  }
  return out;
}
