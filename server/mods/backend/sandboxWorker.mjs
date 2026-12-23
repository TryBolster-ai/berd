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
      get: async (key) => (await call("storage.all"))[key],
      set: (key, value) => call("storage.set", key, value),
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

/** The engine stops busy code with this word, inside a promise as well. */
const explain = (message) =>
  message.error === "interrupted"
    ? { ...message, error: "It worked for too long without a pause" }
    : message;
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
    return work();
  } catch (err) {
    parentPort.postMessage(explain({ kind: "failed", error: err.message }));
  }
};

report(() => {
  const send = vm.newFunction("send", (text) => {
    parentPort.postMessage(explain(JSON.parse(vm.getString(text))));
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
    report(() => call("reply", JSON.stringify(reply))),
  );
  call("run", fn, JSON.stringify({ input, context }));
});
