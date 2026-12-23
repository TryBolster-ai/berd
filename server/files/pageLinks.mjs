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

/** The page with other files in place of the ones it points to. */
export function repoint(node, newIds) {
  const id = newIds.get(fileIn(node));
  return {
    ...node,
    ...(id && {
      attrs:
        node.type === "image"
          ? { ...node.attrs, src: PICTURE + id }
          : { ...node.attrs, id },
    }),
    ...(node.content && {
      content: node.content.map((n) => repoint(n, newIds)),
    }),
  };
}
