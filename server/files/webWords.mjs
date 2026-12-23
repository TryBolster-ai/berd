/* What a website says about itself, out of its HTML. Only with patterns: a page is read
   for a title and a picture, and nothing in it is ever run or shown as it came. */

export function textOf(bytes, contentType = "") {
  const charset =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(
      bytes.subarray(0, 4_096).toString("latin1"),
    )?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};
/* "&eacute;" is an e and the accent, which together are one letter. */
const ACCENTS = {
  grave: "\u0300",
  acute: "\u0301",
  circ: "\u0302",
  tilde: "\u0303",
  uml: "\u0308",
  ring: "\u030a",
  cedil: "\u0327",
};
const named = (name) => {
  const accent = ACCENTS[name.slice(1)];
  return accent
    ? (name[0] + accent).normalize("NFC")
    : ENTITIES[name.toLowerCase()];
};
const plain = (html, most) =>
  html
    .replace(
      /&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,8}));/gi,
      (all, hex, n, name) => {
        if (name) return named(name) ?? all;
        const code = Number.parseInt(hex ?? n, hex ? 16 : 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      },
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, most);

/** `{ title, description, image }` of a website, or null when it says nothing. Reads
    the tags sites have for cards like this one, and else their title. The patterns
    have limits on length, so that no page can keep the server busy. */
export function describe(html, url) {
  const said = new Map();
  for (const [tag] of html.matchAll(/<meta\s[^<>]{0,3000}>/gi)) {
    const of = (name) => {
      const found = new RegExp(
        `\\s${name}\\s{0,5}=\\s{0,5}(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
        "i",
      ).exec(tag);
      return found?.[1] ?? found?.[2] ?? found?.[3];
    };
    const name = (of("property") ?? of("name"))?.toLowerCase();
    const content = of("content");
    if (name && content && !said.has(name)) said.set(name, content);
  }
  const first = (...names) => {
    for (const name of names) if (said.get(name)?.trim()) return said.get(name);
    return "";
  };
  const title = plain(
    first("og:title", "twitter:title") ||
      (/<title[^<>]{0,300}>([^<]{0,1000})/i.exec(html)?.[1] ?? ""),
    200,
  );
  const description = plain(
    first("og:description", "twitter:description", "description"),
    300,
  );
  let image = null;
  try {
    const at = plain(
      first("og:image:secure_url", "og:image", "twitter:image"),
      2_000,
    );
    const found = at && new URL(at, url);
    if (found && /^https?:$/.test(found.protocol)) image = found.href;
  } catch {
    // Not an address.
  }
  return title || description ? { title, description, image } : null;
}
