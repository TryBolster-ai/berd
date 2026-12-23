import { toast } from "sonner";
import { filenameOf, saveBlob } from "./download";
import { useOpenFile } from "./screen/useOpenFile";
import type { HqFile } from "./types";

/* A document, a spreadsheet or slides as a PDF: to keep, and to print. The open editor
   makes it, because only an editor knows where a page ends. So it can only be done with
   the file that is on screen, also with an earlier version of it, and by people who may
   not change it. */

const maker = (file: HqFile) => {
  const { fileId, editor } = useOpenFile.getState();
  return fileId === file.id ? editor.pdf : undefined;
};

/** Whether `savePdf` and `printFile` can do something with this file now. */
export const hasPdf = (file: HqFile) => Boolean(maker(file));

/** A few pages are there at once. A spreadsheet with a thousand takes ten seconds, and
    without a word people pressed the key again and got a second window for printing. */
const SLOW_MS = 700;
const NOTE = { id: "making a pdf" };
let making: Promise<Blob> | null = null;

/** What is on screen now. Throws with words that can be shown.
    @returns nothing when one is being made already */
async function pdfOf(file: HqFile) {
  const make = maker(file);
  if (!make) throw new Error("Open the file first.");
  if (making) return null;
  const slow = setTimeout(
    () => toast.loading("Making the pages…", NOTE),
    SLOW_MS,
  );
  try {
    making = make();
    return await making;
  } finally {
    making = null;
    clearTimeout(slow);
    toast.dismiss(NOTE.id);
  }
}

export async function savePdf(file: HqFile) {
  const pdf = await pdfOf(file);
  if (pdf) saveBlob(pdf, filenameOf({ ...file, kind: "pdf", ext: "pdf" }));
}

/** Long enough for somebody to choose a printer. The browser needs the PDF until then,
    and does not say when it is done. */
const KEPT_MS = 10 * 60_000;

/** Opens the browser's own window for printing, with the pages in it. */
export async function printFile(file: HqFile) {
  const pdf = await pdfOf(file);
  if (!pdf) return;
  const url = URL.createObjectURL(pdf);
  const frame = document.createElement("iframe");
  frame.title = "Pages to print";
  // Not "display: none", as browsers do not print what has no size.
  Object.assign(frame.style, {
    position: "fixed",
    width: "1px",
    height: "1px",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });
  frame.src = url;
  frame.addEventListener("load", () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  });
  document.body.append(frame);
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, KEPT_MS);
}
