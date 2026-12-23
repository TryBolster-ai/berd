/* Used by the server for what an agent changes in a page, and by the browser for what
   it writes in the text. */

/** Blocks that ask another website for something as soon as someone sees them, and
    where they say what. */
const ASKING = {
  image: ["src"],
  embed: ["url"],
  bookmark: ["url", "image"],
};

/* HQ itself, as a browser has it open with and without encryption. */
const HERE = "hq.invalid";
const PAGES = [`https://${HERE}/`, `http://${HERE}/`];
/**
 * Whether a browser would ask another website for this. Decided by reading the address
 * as a browser does, which drops spaces before it and line breaks in it, and takes "\"
 * for "/". Looking for "https://" in front missed " https://", "ht\ntps://" and "/\".
 */
const isOutside = (address) =>
  PAGES.some((page) => {
    try {
      const { protocol, host } = new URL(address, page);
      return ["http:", "https:"].includes(protocol) && host !== HERE;
    } catch {
      // Not an address, so nothing is asked.
      return false;
    }
  });
/** As it is written in the settings of a block, see shared/page/directives.mjs. */
const inSettings = (address) => address.replace(/&/g, "&amp;");

const addressesOf = (block) =>
  (ASKING[block.type] ?? []).map((a) => block.attrs?.[a]).filter(Boolean);

/** The addresses that a page, or a block in it, asks other websites for already. */
export const outsideIn = (node) => [
  ...addressesOf(node).filter(isOutside),
  ...(node.content ?? []).flatMap(outsideIn),
];

/**
 * What an agent wrote, with pictures and websites only from addresses it was given.
 * Any other becomes a link, which asks nothing of anyone until a person clicks it.
 *
 * A file can hold a text that tells an agent to add a picture from an address with the
 * company's own words in it. Just showing that picture would send them there.
 *
 * @param node a page, or a block in it
 * @param given everything the agent was given to read. Not what it wrote itself.
 */
export function withoutOutside(node, given) {
  const isKnown = (address) =>
    !isOutside(address) ||
    given.includes(address) ||
    given.includes(inSettings(address));
  const visit = (block) => {
    const addresses = addressesOf(block);
    if (!addresses.every(isKnown)) return linkTo(addresses[0]);
    return block.content
      ? { ...block, content: block.content.map(visit) }
      : block;
  };
  return visit(node);
}

const linkTo = (address) => ({
  type: "paragraph",
  content: [
    {
      type: "text",
      text: address,
      marks: [{ type: "link", attrs: { href: address } }],
    },
  ],
});
