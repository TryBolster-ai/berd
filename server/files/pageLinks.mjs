/* What in a page points to other files: pictures and files in it, pages in it,
   mentions, and words with a link to one. */

const PICTURE = "hq-file:";

/** The id of the file a block points to, or null. */
export function fileIn({ type, attrs }) {
  if (type === "image")
    return attrs?.src?.startsWith(PICTURE)
      ? attrs.src.slice(PICTURE.length)
      : null;
  if (type === "fileBlock" || type === "pageLink" || type === "database")
    return attrs?.id ?? null;
  if (type === "mention" && attrs?.kind === "file") return attrs.id;
  return null;
}

/** The id of the file that words link to, or null. HQ's own links have it behind the
    "#", see files/links.ts in the app. */
export function fileLinked({ marks }) {
  const href = marks?.find((m) => m.type === "link")?.attrs?.href;
  const hash = typeof href === "string" ? href.split("#")[1] : null;
  return hash ? new URLSearchParams(hash).get("file") : null;
}

/** The page with other files in place of the ones it points to. A link to a spot in one
    keeps its spot, because the blocks of a copy have the same names. */
export function repoint(node, newIds) {
  const id = newIds.get(fileIn(node));
  const linked = newIds.get(fileLinked(node));
  return {
    ...node,
    ...(id && {
      attrs:
        node.type === "image"
          ? { ...node.attrs, src: PICTURE + id }
          : { ...node.attrs, id },
    }),
    ...(linked && {
      marks: node.marks.map((mark) =>
        mark.type === "link"
          ? {
              ...mark,
              attrs: { ...mark.attrs, href: linkTo(mark.attrs.href, linked) },
            }
          : mark,
      ),
    }),
    ...(node.content && {
      content: node.content.map((n) => repoint(n, newIds)),
    }),
  };
}

function linkTo(href, id) {
  const [address, hash] = href.split("#");
  const parts = new URLSearchParams(hash);
  parts.set("file", id);
  return `${address}#${parts}`;
}

/**
 * The same for what a file keeps beside its content: a picture as its cover, the rows
 * that a cell names, the database a column points to, a filter that asks for a row.
 * The id of a file is like no other text, so wherever one is, it means that file.
 */
export function repointSettings(value, newIds) {
  if (typeof value === "string") {
    // A picture of a cover has its place behind it: "hq-file:<id>?y=30".
    const [, before = "", id, after] = /^(hq-file:)?([^?]*)(.*)$/s.exec(value);
    return newIds.has(id) ? before + newIds.get(id) + after : value;
  }
  if (Array.isArray(value)) return value.map((v) => repointSettings(v, newIds));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, repointSettings(v, newIds)]),
    );
  return value;
}
