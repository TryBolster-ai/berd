import { Worker } from "node:worker_threads";
import { ModError } from "../errors.mjs";

const RUN_MS = 60_000;
/** For what waits in the thread to be handed over. The engine has its own limit. */
const THREAD_MB = 96;

/**
 * Runs one function of a mod's server code, and returns its answer and what it
 * logged. `host(op, args)` answers everything the code asks HQ for.
 *
 * What goes wrong in the mod is thrown as a ModError, with `log` on it.
 */
export async function runInSandbox({ code, fn, input, context, host }) {
  const worker = new Worker(new URL("./sandboxWorker.mjs", import.meta.url), {
    workerData: { code, fn, input, context },
    // Not even HQ's own secrets are in the thread the mod's engine runs in.
    env: {},
    stdout: true,
    stderr: true,
    resourceLimits: { maxOldGenerationSizeMb: THREAD_MB },
  });
  let log = "";
  const answer = async ({ id, op, args }) => {
    try {
      worker.postMessage({ id, value: (await host(op, args)) ?? null });
    } catch (err) {
      // Only what was written for people. Anything else names our insides.
      if (!err.statusCode) console.error("[mods]", err.message);
      worker.postMessage({
        id,
        error: err.statusCode ? err.message : "HQ could not do that",
      });
    }
  };
  try {
    const value = await new Promise((resolve, reject) => {
      const fail = (message) => reject(new ModError(message));
      const timer = setTimeout(
        () => fail("It took longer than a minute"),
        RUN_MS,
      );
      worker.on("error", (err) =>
        fail(
          err.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? "It used too much memory"
            : err.message,
        ),
      );
      worker.on("exit", () => {
        clearTimeout(timer);
        fail("It stopped before it was done");
      });
      // The thread has checked these: what the mod sends reaches only the thread.
      worker.on("message", (message) => {
        if (message.kind === "log") log += message.text;
        else if (message.kind === "call") void answer(message);
        else if (message.kind === "done") resolve(message.value);
        else fail(message.error);
      });
    });
    return { value, log };
  } catch (err) {
    err.log = log;
    throw err;
  } finally {
    await worker.terminate();
  }
}
