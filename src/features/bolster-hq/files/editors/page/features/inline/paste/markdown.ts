import { markdownToPage } from "@hq-shared/page/format.mjs";
import { Fragment, type Schema, Slice } from "@tiptap/pm/model";

/* Any one of these is enough: nobody writes them by accident. */
const SURE = [
  /^#{1,6} \S/m,
  /^\s*(```|~~~)/m,
  /^\s*[-*+] \[[ xX]\] /m,
  /^\s*\|.*\|\s*\n\s*\|?\s*:?-+:?\s*\|/m,
  /\[[^\]\n]+\]\((https?:|mailto:|\/|#)[^)\s]*\)/,
  /\*\*[^\s*][^*\n]*\*\*/,
  /^\$\$\s*$/m,
];
/* These have to be there twice, as one line may just start with a dash. */
const LIKELY = [
  /^\s*[-*+] \S.*\n+\s*[-*+] \S/m,
  /^\s*\d{1,3}[.)] \S.*\n+\s*\d{1,3}[.)] \S/m,
  /^> \S/m,
];

/** Whether text was written in Markdown, as chat assistants, GitHub and note apps
    give it when they are copied. */
export const isMarkdown = (text: string) =>
  [...SURE, ...LIKELY].some((sign) => sign.test(text));

/** Text in Markdown as blocks. One paragraph goes into the line it is pasted in. */
export function markdownSlice(text: string, schema: Schema): Slice {
  const doc = schema.nodeFromJSON(markdownToPage(text));
  const isLine =
    doc.childCount === 1 && doc.firstChild?.type.name === "paragraph";
  return isLine
    ? new Slice(doc.content, 1, 1)
    : new Slice(Fragment.from(doc.content), 0, 0);
}
