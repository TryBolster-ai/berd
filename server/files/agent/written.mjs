import { markdownToPage } from "../../shared/page/format.mjs";
import { FileError } from "../errors.mjs";
import { withoutOutside } from "./shared/outside.mjs";

/**
 * What an agent wrote, as a page.
 *
 * @param given what the agent was given to read, see shared/outside.mjs
 * @throws words the agent can correct itself with
 */
export function writtenPage(markdown, given) {
  let page;
  try {
    page = markdownToPage(markdown);
  } catch (err) {
    throw new FileError(`This cannot be in a page: ${err.message}`);
  }
  return withoutOutside(page, given);
}
