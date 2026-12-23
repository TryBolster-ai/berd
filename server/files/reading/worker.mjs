import { parentPort, workerData } from "node:worker_threads";
import { officeText } from "./office.mjs";

/* The thread that reads files. See thread.mjs for what guards it. */

/* The limit Node puts on a thread does not count the memory PDFium takes, so this
   does. PDFium asks for more in this one way, and gives up when it is refused. */
const grow = WebAssembly.Memory.prototype.grow;
WebAssembly.Memory.prototype.grow = function (pages) {
  if (this.buffer.byteLength + pages * 65_536 > workerData.maxBytes)
    throw new RangeError("this PDF takes too much memory");
  return grow.call(this, pages);
};

/* What reads them is only loaded when there is one, because starting PDFium takes
   longer than reading a letter. */
const textIn = async ({ ext, bytes }) => {
  if (ext === "pdf") return (await import("./pdf.mjs")).pdfText(bytes);
  if (ext === "md") return pageIn(Buffer.from(bytes).toString("utf8"));
  return officeText(ext, bytes);
};
/** Markdown gives a whole page, as JSON. See markdown.mjs. */
const pageIn = async (text) => {
  const { markdownToPage } = await import("../../shared/page/format.mjs");
  return JSON.stringify(markdownToPage(text));
};

parentPort.on("message", async ({ id, file }) => {
  try {
    parentPort.postMessage({ id, text: await textIn(file) });
  } catch (err) {
    parentPort.postMessage({ id, problem: err?.message ?? String(err) });
  }
});
