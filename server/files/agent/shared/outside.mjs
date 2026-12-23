/* Used by the server for what an agent changes in a page, and by the browser for what
   it writes in the text. */

/** Blocks that ask another website for something as soon as someone sees them, and
    where they say what. */
const ASKING = {
  image: ["src"],
  embed: ["url"],
  bookmark: ["url", "image"],
};
const isOutside = (address) => /^(https?:)?\/\//i.test(address);
/** As it is written in the settings of a block, see shared/page/directives.mjs. */
const inSettings = (address) => address.replace(/&/g, "&amp;");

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
    !address ||
    !isOutside(address) ||
    given.includes(address) ||
    given.includes(inSettings(address));
  const visit = (block) => {
    const addresses = (ASKING[block.type] ?? []).map((a) => block.attrs?.[a]);
    if (!addresses.every(isKnown)) return linkTo(addresses.find(Boolean));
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
