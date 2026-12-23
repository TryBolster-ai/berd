/* Markdown can say things that a page has no place for. A picture stands inside a
   sentence there, and on a line of its own in a page. A list item can start with code,
   and here with a line of text. Such things get the closest place they can have, instead
   of the whole text being refused. No words are left out. */

/** The kinds of blocks that can be right in each kind of block. */
const holdings = (schema) =>
  new Map(
    Object.values(schema.nodes).map(({ name, contentMatch }) => {
      const kinds = new Set();
      const steps = [contentMatch];
      // It grows while it is read, until there is nowhere left to go.
      for (const step of steps)
        for (let i = 0; i < step.edgeCount; i++) {
          const { type, next } = step.edge(i);
          kinds.add(type.name);
          if (!steps.includes(next)) steps.push(next);
        }
      return [name, kinds];
    }),
  );

/** A link in a link, or bold in bold. Text here can be one of them once, and the outer
    one counts: it holds all of the words. The parser puts it last. */
const markedOnce = (node) =>
  node.marks
    ? {
        ...node,
        marks: [...new Map(node.marks.map((m) => [m.type, m])).values()],
      }
    : node;

const PARAGRAPH = "paragraph";
const isPicture = (node) => node.type === "image";
/** Formatting is for words, and a picture in a page is no link. */
const bare = ({ marks, ...picture }) => picture;

const trimmed = (words) => {
  const line = words.map((node) => ({ ...node }));
  const first = line[0];
  if (first?.type === "text") first.text = first.text.trimStart();
  const last = line.at(-1);
  if (last?.type === "text") last.text = last.text.trimEnd();
  return line.filter((node) => node.type !== "text" || node.text);
};

/** The lines and pictures of one paragraph, in the order they were in. */
function apart(paragraph) {
  const out = [];
  let words = [];
  const endLine = () => {
    const content = trimmed(words);
    if (content.length > 0) out.push({ ...paragraph, content });
    words = [];
  };
  for (const node of paragraph.content)
    if (isPicture(node)) {
      endLine();
      out.push(bare(node));
    } else words.push(node);
  endLine();
  return out;
}

/** One line without its pictures, and those behind it. */
function pulledOut(line) {
  const words = [];
  for (const node of line.content) {
    if (isPicture(node)) continue;
    // There was a space on both sides of the picture.
    const isDouble =
      node.type === "text" && /\s$/.test(words.at(-1)?.text ?? "");
    const next = isDouble ? { ...node, text: node.text.trimStart() } : node;
    if (next.text !== "") words.push(next);
  }
  return [
    { ...line, content: trimmed(words) },
    ...line.content.filter(isPicture).map(bare),
  ];
}

const MOST_COLUMNS = 5;

/** Columns stand beside something. One alone is what is in it, and there is room for no
    more than five. */
function besideEachOther(node) {
  const { content } = node;
  if (content.length < 2) return content.flatMap((c) => c.content);
  if (content.length <= MOST_COLUMNS) return [node];
  const rest = content.slice(MOST_COLUMNS - 1);
  const last = { ...rest[0], content: rest.flatMap((c) => c.content) };
  return [{ ...node, content: [...content.slice(0, MOST_COLUMNS - 1), last] }];
}

/**
 * @param schema what a page can hold
 * @returns a function that makes parsed Markdown fit in it
 */
export function fitting(schema) {
  const holds = holdings(schema);
  const typeOf = (node) => schema.nodes[node.type];

  /** Words that stand between blocks get a line. */
  const inLines = (nodes) => {
    const out = [];
    let line = null;
    for (const node of nodes) {
      const isInline = !isPicture(node) && typeOf(node).isInline;
      if (!isInline) out.push(node);
      else if (line) line.content.push(node);
      else out.push({ type: PARAGRAPH, content: [node] });
      line = isInline ? out.at(-1) : null;
    }
    return out;
  };

  /** The block itself, with behind it what cannot be in it.
      @param mayCut whether one line can become several here. A cell has no room. */
  const fit = (node, mayCut) => {
    if (!node.content) return [node];
    const type = typeOf(node);
    if (type.isTextblock) {
      const line = { ...node, content: node.content.map(markedOnce) };
      if (!line.content.some(isPicture)) return [line];
      return mayCut && line.type === PARAGRAPH ? apart(line) : pulledOut(line);
    }
    const kinds = holds.get(node.type);
    const inside = inLines(node.content).flatMap((n) =>
      fit(n, kinds.has("image")),
    );
    const stays = inside.filter((n) => kinds.has(n.type));
    const behind = inside.filter((n) => !kinds.has(n.type));
    // A list item starts with a line, and a cell has one.
    const start = type.contentMatch;
    const first = stays[0] && start.matchType(typeOf(stays[0]));
    if (!start.validEnd && !first && start.matchType(schema.nodes[PARAGRAPH]))
      stays.unshift({ type: PARAGRAPH });
    if (node.type === "columns")
      return [...besideEachOther({ ...node, content: stays }), ...behind];
    // Without what it is made of, as a table without rows, it is nothing.
    if (stays.length === 0 && !start.validEnd) return behind;
    return [{ ...node, content: stays }, ...behind];
  };

  /** Half of something, such as a column that stands alone, is what is in it. */
  const onPage = (nodes) =>
    nodes.flatMap((n) =>
      holds.get("doc").has(n.type) ? [n] : onPage(n.content ?? []),
    );
  return (doc) => ({
    ...doc,
    content: onPage(inLines(doc.content).flatMap((n) => fit(n, true))),
  });
}
