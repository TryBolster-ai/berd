import { parentPort, workerData } from "node:worker_threads";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";

/* One run of a mod's server code, in a JavaScript engine of its own.

   The engine is compiled to WebAssembly, so the mod has no Node, files, network,
   environment or database: only what PRELUDE gives it, and each of those is a
   request that HQ checks and answers. It runs in a thread, so a mod that never
   stops cannot hold up HQ. */

const MEMORY_BYTES = 64 * 1024 * 1024;
const STACK_BYTES = 512 * 1024;
/** Without waiting for anything in between. */
const BUSY_MS = 5_000;
const MAX_CALLS = 300;
/** Asked of HQ at the same time. The rest wait here: what HQ reads to answer
    them takes memory that everyone's HQ needs. */
const CALLS_AT_ONCE = 4;
const MAX_MESSAGE = 1_000_000;
const MAX_LOG = 4_000;
const MAX_ERROR = 500;

const PRELUDE = `(() => {
  const send = __send;
  delete globalThis.__send;
  const post = (message) => send(JSON.stringify(message));
  const calls = new Map();
  const functions = new Map();
  let nextId = 1;
  const call = (op, ...args) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      calls.set(id, { resolve, reject });
      post({ kind: "call", id, op, args });
    });
  const say = (v) => (typeof v === "string" ? v : JSON.stringify(v) ?? String(v));
  globalThis.console = Object.fromEntries(
    ["log", "info", "warn", "error"].map((level) => [
      level,
      (...parts) => post({ kind: "log", text: parts.map(say).join(" ") }),
    ]),
  );
  const server = Object.freeze({
    fn: (name, run) => void functions.set(String(name), run),
  });
  const hq = Object.freeze({
    read: (what, query = {}) => call("read", what, query),
    post: (message) => call("post", message),
    ai: (prompt) => call("ai", prompt),
    fetch: (request) => call("fetch", request),
    hmac: (key, text) => call("hmac", key, text),
    storage: Object.freeze({
      all: () => call("storage.all"),
      get: async (key) => (await call("storage.get", key)) ?? undefined,
      set: (key, value) => call("storage.set", key, value),
      add: (key, n = 1) => call("storage.add", key, n),
      delete: (key) => call("storage.delete", key),
    }),
  });
  return {
    server,
    hq,
    reply(text) {
      const { id, value, error } = JSON.parse(text);
      const waiting = calls.get(id);
      calls.delete(id);
      if (error === undefined) waiting?.resolve(value);
      else waiting?.reject(new Error(error));
    },
    run(name, text) {
      const { input, context } = JSON.parse(text);
      const fn = functions.get(name);
      Promise.resolve()
        .then(() => {
          if (typeof fn !== "function")
            throw new Error('There is no server function "' + name + '"');
          return fn(input, context);
        })
        .then(
          (value) => post({ kind: "done", value: value === undefined ? null : value }),
          (err) => post({ kind: "failed", error: String(err?.message ?? err) }),
        );
    },
  };
})()`;

const { code, fn, input, context } = workerData;
const quickjs = await newQuickJSWASMModuleFromVariant(variant);
const runtime = quickjs.newRuntime();
runtime.setMemoryLimit(MEMORY_BYTES);
runtime.setMaxStackSize(STACK_BYTES);
let busyUntil = 0;
runtime.setInterruptHandler(() => Date.now() > busyUntil);
const vm = runtime.newContext();

let settled = false;
let calls = 0;
let logged = 0;
/** Asked by the mod and not answered yet, and those of them HQ has. */
let unanswered = 0;
let asked = 0;
const waiting = [];

const settle = (message) => {
  if (settled) return;
  settled = true;
  parentPort.postMessage(message);
};
const giveUp = (reason) =>
  settle({
    kind: "failed",
    error:
      // What the engine says when it stops busy code, inside a promise as well.
      reason === "interrupted"
        ? "It worked for too long without a pause"
        : String(reason).slice(0, MAX_ERROR),
  });
const askHq = () => {
  while (asked < CALLS_AT_ONCE && waiting.length > 0) {
    asked += 1;
    parentPort.postMessage(waiting.shift());
  }
};

/**
 * One message from the mod. The mod can change JSON and everything else PRELUDE
 * builds on, so a message may hold anything at all. Only what is checked here
 * goes on to HQ: a message of an unexpected shape used to stop the whole server.
 */
const receive = (text) => {
  if (settled) return;
  if (text.length > MAX_MESSAGE) return giveUp("It hands HQ too much at once");
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    // Handled as any other message of no known kind.
  }
  switch (message?.kind) {
    case "log": {
      const line = `${message.text}\n`.slice(0, MAX_LOG - logged);
      logged += line.length;
      if (line) parentPort.postMessage({ kind: "log", text: line });
      return;
    }
    case "call": {
      const { id, op, args } = message;
      if (!Number.isInteger(id) || typeof op !== "string") break;
      if (!Array.isArray(args)) break;
      calls += 1;
      if (calls > MAX_CALLS) return giveUp("It asks HQ for too much");
      unanswered += 1;
      waiting.push({ kind: "call", id, op, args });
      return askHq();
    }
    case "done":
      return settle({ kind: "done", value: message.value ?? null });
    case "failed":
      return giveUp(message.error);
  }
  giveUp("It sent HQ something it does not understand");
};
const fail = (handle) => {
  const err = vm.dump(handle);
  handle.dispose();
  const message = String(err?.message ?? err);
  throw new Error(message);
};
/** Runs something in the engine, then whatever that made ready to go on. */
const enter = (work) => {
  busyUntil = Date.now() + BUSY_MS;
  const result = work();
  if (result.error) fail(result.error);
  const jobs = runtime.executePendingJobs();
  if (jobs.error) fail(jobs.error);
  return result.value;
};
const report = (work) => {
  try {
    work();
  } catch (err) {
    giveUp(err.message);
  }
};
/** With nothing left to run and nothing on its way, no answer will ever come. It
    used to hold its place until the minute was over. */
const checkStuck = () => {
  if (unanswered === 0)
    giveUp("It never finished: it waits for something that will not happen");
};

report(() => {
  const send = vm.newFunction("send", (text) => {
    receive(vm.getString(text));
  });
  vm.setProp(vm.global, "__send", send);
  const api = enter(() => vm.evalCode(PRELUDE));
  const call = (name, ...texts) => {
    const method = vm.getProp(api, name);
    const handles = texts.map((t) => vm.newString(t));
    enter(() => vm.callFunction(method, vm.undefined, ...handles)).dispose();
    for (const handle of [method, ...handles]) handle.dispose();
  };
  const load = enter(() =>
    vm.evalCode(`(function(server, hq){"use strict";\n${code}\n})`, "mod.js"),
  );
  const [server, hq] = ["server", "hq"].map((name) => vm.getProp(api, name));
  enter(() => vm.callFunction(load, vm.undefined, server, hq)).dispose();
  parentPort.on("message", (reply) =>
    report(() => {
      asked -= 1;
      unanswered -= 1;
      askHq();
      call("reply", JSON.stringify(reply));
      checkStuck();
    }),
  );
  call("run", fn, JSON.stringify({ input, context }));
  checkStuck();
});
