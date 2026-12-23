import { Worker } from "node:worker_threads";
import { ModError } from "../errors.mjs";

const RUN_MS = 60_000;

/**
 * Runs one function of a mod's server code, and returns its answer and what it
 * logged. `host(op, args)` answers everything the code asks HQ for.
 *
 * What goes wrong in the mod is thrown as a ModError, with `log` on it.
 *
 * Everything between HQ and the thread is text, and is taken apart only here, right
 * before it is used. The thread used to take answers apart and had a memory limit for
 * that, but a list of a few hundred thousand small things goes over such a limit in
 * one step, and then Node ends all of HQ instead of the thread.
 */
export async function runInSandbox({ code, fn, input, context, host }) {
  const worker = new Worker(new URL("./sandboxWorker.mjs", import.meta.url), {
    workerData: { code, fn, input: JSON.stringify({ input, context }) },
    // Not even HQ's own secrets are in the thread the mod's engine runs in.
    env: {},
    stdout: true,
    stderr: true,
  });
  let log = "";
  const ask = async (op, args) => {
    try {
      return { value: (await host(op, args)) ?? null };
    } catch (err) {
      // Only what was written for people. Anything else names our insides.
      if (!err.statusCode) console.error("[mods]", err.message);
      return { error: err.statusCode ? err.message : "HQ could not do that" };
    }
  };
  const answer = async (id, op, args) =>
    worker.postMessage({
      id,
      text: JSON.stringify({ id, ...(await ask(op, args)) }),
    });
  try {
    const value = await new Promise((resolve, reject) => {
      const fail = (message) => reject(new ModError(message));
      const timer = setTimeout(
        () => fail("It took longer than a minute"),
        RUN_MS,
      );
      worker.on("error", (err) => fail(err.message));
      worker.on("exit", () => {
        clearTimeout(timer);
        fail("It stopped before it was done");
      });
      worker.on("message", ({ kind, text, id, op }) => {
        if (kind === "log") log += text;
        else if (kind === "failed") fail(text);
        else {
          // The mod can change JSON itself, so this may be anything at all.
          let data;
          try {
            data = JSON.parse(text);
          } catch {
            return fail("It sent HQ something it does not understand");
          }
          if (kind === "done") resolve(data);
          else if (Array.isArray(data)) void answer(id, op, data);
          else fail("It sent HQ something it does not understand");
        }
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
