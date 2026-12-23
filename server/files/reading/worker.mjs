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

const textIn = async ({ ext, bytes }) => {
  if (ext !== "pdf") return officeText(ext, bytes);
  // Only when there is one, because starting PDFium takes longer than reading a letter.
  const { pdfText } = await import("./pdf.mjs");
  return pdfText(bytes);
};

parentPort.on("message", async ({ id, file }) => {
  try {
    parentPort.postMessage({ id, text: await textIn(file) });
  } catch (err) {
    parentPort.postMessage({ id, problem: err?.message ?? String(err) });
  }
});
