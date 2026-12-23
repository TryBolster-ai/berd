import { Worker } from "node:worker_threads";
import { MEMORY_LIMIT } from "../../memoryLimit.mjs";

/* Anyone can upload a file, and some are broken or made to do harm. So they are only
   read in a thread of their own, which can be slow, run out of memory or crash
   without the rest of HQ noticing. What PDFium takes is counted for HQ as a whole, so it
   gets a part of what there is: with all of it in use, HQ itself is stopped. */
const MAX_BYTES = Math.min(1024 * 1024 * 1024, MEMORY_LIMIT / 3);
const MAX_HEAP_MB = 512;
/* PDFium never gives memory back, so a thread nobody needs is ended. */
const IDLE_MS = 60_000;

/**
 * Reads the words in files, one after the other in the same thread. When one takes too
 * long or breaks the thread, only that one fails and the next gets a new thread.
 *
 * @param longestMs for one file
 */
export function createReader({
  longestMs,
  maxBytes = MAX_BYTES,
  idleMs = IDLE_MS,
} = {}) {
  let thread = null;
  let idle = null;
  let last = Promise.resolve();
  let count = 0;

  const end = () => {
    clearTimeout(idle);
    const ending = thread?.terminate();
    thread = null;
    return ending;
  };

  const one = ({ ext, bytes: theirs }) =>
    new Promise((resolve, reject) => {
      clearTimeout(idle);
      thread ??= new Worker(new URL("./worker.mjs", import.meta.url), {
        workerData: { maxBytes },
        resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB },
      });
      const worker = thread;
      // Only while there is work, so that it never keeps the server from ending.
      worker.ref();
      const id = ++count;
      const done = (settle, value) => {
        clearTimeout(late);
        worker.off("message", hear);
        worker.off("error", fail);
        worker.off("exit", gone);
        worker.unref();
        if (thread === worker) {
          idle = setTimeout(end, idleMs);
          idle.unref();
        }
        settle(value);
      };
      const hear = (reply) => {
        if (reply.id !== id) return;
        if ("problem" in reply) done(reject, new Error(reply.problem));
        else done(resolve, reply.text);
      };
      const fail = (err) => {
        if (thread === worker) thread = null;
        done(reject, err);
      };
      const gone = () => fail(new Error("the thread ended"));
      const late = setTimeout(() => {
        void worker.terminate();
        fail(new Error("it took too long"));
      }, longestMs);
      worker.on("message", hear);
      worker.on("error", fail);
      worker.on("exit", gone);
      // A copy that is then handed over, so the caller keeps its own.
      const bytes = new Uint8Array(theirs);
      worker.postMessage({ id, file: { ext, bytes } }, [bytes.buffer]);
    });

  return {
    read(file) {
      const work = last.then(() => one(file));
      last = work.catch(() => {});
      return work;
    },
    end,
  };
}
