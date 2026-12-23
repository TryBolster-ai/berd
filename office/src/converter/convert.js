import { unreached } from "../conversation.js";

const LONGEST_MS = 120_000;
const BASE = new URL("../../converter/", import.meta.url).href;

/**
 * Turns an office file into another form.
 *
 * @param job from, to   the endings, and "bin" for the form the editors work with
 *            bytes
 *            media, fonts   [name, bytes] pairs that go with it
 *            pages       how the editor laid out the pages, for a PDF
 *            password    of the file, if it has one
 * @returns the bytes, and the pictures when the form cannot hold them itself. Throws
 *          `unreached` when it is the converter that did not come, and not the file that it
 *          could not read
 */
export function convert(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker.js", import.meta.url));
    const end = (settle, value) => {
      clearTimeout(timer);
      worker.terminate();
      settle(value);
    };
    const fail = (text) => end(reject, new Error(text));
    const timer = setTimeout(fail, LONGEST_MS, "The file took too long");
    // Without a message there was nothing to run.
    worker.onerror = ({ message }) =>
      message ? fail(message) : end(reject, unreached());
    worker.onmessage = ({ data }) => {
      if (data.isMissing) end(reject, unreached());
      else if (data.error) fail(data.error);
      else end(resolve, data);
    };
    worker.postMessage({ ...job, base: BASE });
  });
}
