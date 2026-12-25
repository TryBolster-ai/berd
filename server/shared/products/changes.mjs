/* What HQ's server and its screens both have to know about a change to a product, so that
   no button is offered that the server refuses, and nothing is typed that it cuts off. */

/**
 * Whether HQ's own agent would be needed and there is none for this product. Counting
 * comes first, before a product manager is on. And an undo that nothing stands in the way
 * of is done without any model, so people can take back what they changed themselves in a
 * product that never got a product manager.
 */
export const lacksManager = (product, { kind, prNumber = null }) =>
  product.stage !== "on" &&
  kind !== "count" &&
  !(kind === "undo" && prNumber === null);

/** Where a change that people code themselves can be, from the first word until it is
    merged. */
export const CODED_BY_PEOPLE = ["coding", "building", "ready", "stuck"];

/** How long the words may be that go with a change to GitHub, in letters. */
export const LONGEST = { title: 160, what: 4_000, tryIt: 2_000 };
