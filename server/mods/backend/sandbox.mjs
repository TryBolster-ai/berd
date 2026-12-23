import { Worker } from "node:worker_threads";
import { toJson } from "../../jsonText.mjs";
import { ModError } from "../errors.mjs";

const RUN_MS = 60_000;
/** All answers of HQ in one run. Making them holds up everyone's HQ. */
const MAX_ANSWERS = 20_000_000;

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
export async function runInSandbox({
  code,
  fn,
  input,
  context,
  host,
  runMs = RUN_MS,
}) {
  const worker = new Worker(new URL("./sandboxWorker.mjs", import.meta.url), {
    workerData: { code, fn, input: JSON.stringify({ input, context }) },
    // Not even HQ's own secrets are in the thread the mod's engine runs in.
    env: {},
    stdout: true,
    stderr: true,
  });
  let log = "";
  /** HQ's answer as text. Whatever cannot be put in text counts as going wrong. */
  const ask = async (id, op, args) => {
    try {
      const value = toJson((await host(op, args)) ?? null);
      return `{"id":${id},"value":${value}}`;
    } catch (err) {
      // Only what was written for people. Anything else names our insides.
      if (!err.statusCode) console.error("[mods]", err.message);
      const error = err.statusCode ? err.message : "HQ could not do that";
      return JSON.stringify({ id, error });
    }
  };
  try {
    const value = await new Promise((resolve, reject) => {
      const fail = (message) => reject(new ModError(message));
      /** What the function returned or threw, from when it did. The run goes on until
          nothing it started is left, and that can no longer change its outcome. */
      let outcome = null;
      const end = (reason) => (outcome ? outcome() : fail(reason));
      const timer = setTimeout(
        () => end("It took longer than a minute"),
        runMs,
      );
      let answered = 0;
      const answer = async (id, op, args) => {
        const text = await ask(id, op, args);
        answered += text.length;
        if (answered > MAX_ANSWERS) end("It asks HQ for too much");
        else worker.postMessage({ id, text });
      };
      worker.on("error", (err) => end(err.message));
      worker.on("exit", () => {
        clearTimeout(timer);
        end("It stopped before it was done");
      });
      worker.on("message", ({ kind, text, id, op }) => {
        if (kind === "log") log += text;
        else if (kind === "failed") outcome ??= () => fail(text);
        else if (kind === "end") end("It ended without an answer");
        else {
          // The mod can change JSON itself, so this may be anything at all.
          let data;
          try {
            data = JSON.parse(text);
          } catch {
            return end("It sent HQ something it does not understand");
          }
          if (kind === "done") outcome ??= () => resolve(data);
          else if (Array.isArray(data)) void answer(id, op, data);
          else end("It sent HQ something it does not understand");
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
