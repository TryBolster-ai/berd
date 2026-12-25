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

/**
 * Built or sent, with only GitHub's tests still to come. HQ's agent is not at it then, so a
 * person need not stop anything before they go on with it on their computer.
 *
 * A check that waits says so by itself, because the server takes it away once HQ's agent
 * begins another round (`claim` in server/products/work.mjs). It used to stay, and only the
 * server could tell the two apart, by what it had asked the agent for. The screens cannot
 * see that, and offered a Start that was refused.
 */
export const waitsForTests = ({ status, sha, checks }) =>
  status === "building" &&
  Boolean(sha) &&
  checks.some((c) => c.id === "tests" && c.state === "waiting");

/** How long the words may be that go with a change to GitHub, in letters. */
export const LONGEST = { title: 160, what: 4_000, tryIt: 2_000 };
