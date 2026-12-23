import { Worker } from "node:worker_threads";
import { ModError } from "../errors.mjs";

const RUN_MS = 60_000;
const MAX_AT_ONCE = 4;
const MAX_WAITING = 40;
const MAX_CALLS = 300;
const MAX_LOG = 4_000;
const MAX_RESULT = 1_000_000;

let running = 0;
const waiting = [];

/* A few at a time. Each takes a thread and up to 64 MB, on the machine that also
   answers everyone's messages. */
async function takeTurn() {
  if (running < MAX_AT_ONCE) running += 1;
  else if (waiting.length >= MAX_WAITING)
    throw new ModError("Too many mods are busy. Try again in a moment", 503);
  else await new Promise((resolve) => waiting.push(resolve));
  return () => {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  };
}

/**
 * Runs one function of a mod's server code, and returns its answer and what it
 * logged. `host(op, args)` answers everything the code asks HQ for.
 *
 * What goes wrong in the mod is thrown as a ModError, with `log` on it.
 */
export async function runInSandbox({ code, fn, input, context, host }) {
  const done = await takeTurn();
  const worker = new Worker(new URL("./sandboxWorker.mjs", import.meta.url), {
    workerData: { code, fn, input, context },
    // Not even HQ's own secrets are in the thread the mod's engine runs in.
    env: {},
    stdout: true,
    stderr: true,
  });
  let log = "";
  let calls = 0;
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
      worker.on("message", async (message) => {
        if (message.kind === "done") {
          if ((JSON.stringify(message.value) ?? "").length > MAX_RESULT)
            fail("Its answer is too long");
          resolve(message.value);
        } else if (message.kind === "failed") fail(message.error);
        else if (message.kind === "log")
          log = `${log}${message.text}\n`.slice(0, MAX_LOG);
        else if (message.kind === "call") {
          const { id, op, args } = message;
          calls += 1;
          try {
            if (calls > MAX_CALLS)
              throw new ModError("It asks HQ for too much");
            const value = await host(op, args);
            worker.postMessage({ id, value: value ?? null });
          } catch (err) {
            // Only what was written for people. Anything else names our insides.
            if (!err.statusCode) console.error("[mods]", err.message);
            worker.postMessage({
              id,
              error: err.statusCode ? err.message : "HQ could not do that",
            });
          }
        }
      });
    });
    return { value, log };
  } catch (err) {
    err.log = log;
    throw err;
  } finally {
    await worker.terminate();
    done();
  }
}
