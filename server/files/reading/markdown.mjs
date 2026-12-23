import { markdownToPage } from "../../shared/page/format.mjs";
import { FileError } from "../errors.mjs";
import { createReader } from "./thread.mjs";

/* Markdown takes no time to read, unless it is broken or made to do harm: a hundred
   thousand stars take minutes, and lists deep inside each other fill the memory. All
   of HQ stood still or stopped meanwhile. So it is read in a thread like any other
   file that someone brings, except when it is so short that nothing in it can take
   long. Not in the thread of PDFs and office files, so that nobody who only makes a
   page waits for one of those. */
const SHORT = 2_000;
/** Some five hundred pages of a book. An open page has a lot more to it than its text,
    and one ten times as long took all the memory of the server. */
const LONGEST = 1_000_000;

const reader = createReader({ longestMs: 10_000 });

/** Markdown as a page, or an error that says why it cannot be one. */
export async function readMarkdown(markdown) {
  const text = String(markdown ?? "");
  if (text.length > LONGEST)
    throw new FileError("That is too long for one page");
  try {
    if (text.length <= SHORT) return markdownToPage(text);
    const bytes = Buffer.from(text);
    return JSON.parse(await reader.read({ ext: "md", bytes }));
  } catch (err) {
    throw new FileError(`That cannot be a page: ${err.message}`);
  }
}
