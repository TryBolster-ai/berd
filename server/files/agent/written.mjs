import { readMarkdown } from "../reading/markdown.mjs";
import { withoutOutside } from "./shared/outside.mjs";

/**
 * What an agent wrote, as a page.
 *
 * @param given what the agent was given to read, see shared/outside.mjs
 * @throws words the agent can correct itself with
 */
export const writtenPage = async (markdown, given) =>
  withoutOutside(await readMarkdown(markdown), given);
