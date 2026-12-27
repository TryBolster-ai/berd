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
/** One request or answer, and all requests HQ has of one run. */
const MAX_TEXT = 1_000_000;
/** All requests of one run. */
const MAX_REQUESTS = 10_000_000;
const MAX_LOG = 4_000;
const MAX_ERROR = 500;

/** What the engine says when it stops a mod, in words for people. */
const ENGINE_ERRORS = new Map([
  ["interrupted", "It worked for too long without a pause"],
  ["out of memory", "It used too much memory"],
]);

const PRELUDE = `(() => {
  const send = __send;
  delete globalThis.__send;
  const calls = new Map();
  const functions = new Map();
  let nextId = 1;
  const call = (op, ...args) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      calls.set(id, { resolve, reject });
      send("call", JSON.stringify(args), id, op);
    });
  const reason = (err) => String(err?.message ?? err).slice(0, ${MAX_ERROR});
  const say = (v) => (typeof v === "string" ? v : JSON.stringify(v) ?? String(v));
  globalThis.console = Object.fromEntries(
    ["log", "info", "warn", "error"].map((level) => [
      level,
      (...parts) => send("log", parts.map(say).join(" ")),
    ]),
  );
  const server = Object.freeze({
    fn: (name, run) => void functions.set(String(name), run),
  });
  const hq = Object.freeze({
    read: (what, query = {}) => call("read", what, query),
    post: (message) => call("post", message),
    ai: (prompt) => call("ai", prompt),
    fetch: async (request) => {
      const { text, ...answer } = await call("fetch", request);
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { ...answer, json, text: json === null ? text : "" };
    },
    hmac: (key, text) => call("hmac", key, text),
    storage: Object.freeze({
      all: () => call("storage.all"),
      get: async (key) => (await call("storage.get", key)) ?? undefined,
      set: (key, value) => call("storage.set", key, value),
      add: (key, n = 1) => call("storage.add", key, n),
      delete: (key) => call("storage.delete", key),
    }),
    tables: () => call("table.names"),
    table: (name) =>
      Object.freeze({
        list: (query = {}) => call("table.list", String(name), query),
        get: (id) => call("table.get", String(name), String(id)),
        count: (where) => call("table.count", String(name), where),
        insert: (row) => call("table.insert", String(name), row),
        upsert: (id, row) => call("table.upsert", String(name), String(id), row),
        delete: (id) => call("table.delete", String(name), String(id)),
        clear: () => call("table.clear", String(name)),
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
          (value) => send("done", JSON.stringify(value) ?? "null"),
          (err) => send("failed", reason(err)),
        );
    },
    reason,
  };
})()`;

const { code, fn, input } = workerData;
const quickjs = await newQuickJSWASMModuleFromVariant(variant);
const runtime = quickjs.newRuntime();
runtime.setMemoryLimit(MEMORY_BYTES);
runtime.setMaxStackSize(STACK_BYTES);
let busyUntil = 0;
runtime.setInterruptHandler(() => Date.now() > busyUntil);
const vm = runtime.newContext();
/** What PRELUDE returns, once it has run. */
let api = null;

let ended = false;
/** Whether the function has returned or thrown. */
let hasOutcome = false;
let calls = 0;
let logged = 0;
/** Asked by the mod and not answered yet. */
let unanswered = 0;
const waiting = [];
let requested = 0;
/** How long each request is that HQ has now. */
const asked = new Map();

/** What the function returned or threw. HQ is told at once and keeps to it. */
const tellOutcome = (kind, text) => {
  if (hasOutcome) return;
  hasOutcome = true;
  const own = kind === "failed" && ENGINE_ERRORS.get(text);
  parentPort.postMessage({ kind, text: own || text });
};
/** Ends the run now. `reason` counts only when the function has no outcome yet. */
const giveUp = (reason) => {
  if (ended) return;
  ended = true;
  tellOutcome("failed", reason);
  parentPort.postMessage({ kind: "end" });
};
const askHq = () => {
  while (waiting.length > 0 && asked.size < CALLS_AT_ONCE) {
    const size = waiting[0].text.length;
    const now = [...asked.values()].reduce((sum, n) => sum + n, 0);
    if (asked.size > 0 && now + size > MAX_TEXT) return;
    asked.set(waiting[0].id, size);
    parentPort.postMessage(waiting.shift());
  }
};

/** Text from the engine, or null when it is no text or too long. Nothing else is
    ever taken over: a large object could need more memory than HQ has. */
const textOf = (handle, max) => {
  if (vm.typeof(handle) !== "string") return null;
  // Asked first, because taking it over makes a copy.
  const length = vm.getProp(handle, "length");
  const size = vm.getNumber(length);
  length.dispose();
  return size > max ? null : vm.getString(handle);
};

/** What PRELUDE sends. The mod can change what that builds on, so `text` may say
    anything, and only HQ takes it apart. */
const receive = (kind, handle, id, op) => {
  if (ended) return;
  const text = textOf(handle, MAX_TEXT);
  if (text === null) return giveUp("It hands HQ too much at once, or no data");
  if (kind === "log") {
    const line = `${text}\n`.slice(0, MAX_LOG - logged);
    logged += line.length;
    if (line) parentPort.postMessage({ kind, text: line });
  } else if (kind === "call") {
    calls += 1;
    requested += text.length;
    if (calls > MAX_CALLS || requested > MAX_REQUESTS)
      return giveUp("It asks HQ for too much");
    unanswered += 1;
    waiting.push({ kind, text, id, op });
    askHq();
  } else tellOutcome(kind, text);
};
const fail = (handle) => {
  busyUntil = Date.now() + BUSY_MS;
  const said = api && vm.callFunction(vm.getProp(api, "reason"), api, handle);
  handle.dispose();
  throw new Error(
    (said?.value && textOf(said.value, MAX_ERROR)) ||
      "It failed, and there may be no memory left to say why",
  );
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
/**
 * Ends the run once HQ has answered everything. What the function asked for without
 * waiting for it happens too: it is common to save something that way, and ending
 * the thread at once would lose what still waits here.
 *
 * Without an outcome by then none will ever come. Such a run used to hold its place
 * until the minute was over.
 */
const checkDone = () => {
  if (unanswered === 0)
    giveUp("It never finished: it waits for something that will not happen");
};

report(() => {
  const send = vm.newFunction("send", (kind, text, id, op) =>
    receive(
      vm.getString(kind),
      text,
      id && vm.getNumber(id),
      op && vm.getString(op),
    ),
  );
  vm.setProp(vm.global, "__send", send);
  api = enter(() => vm.evalCode(PRELUDE));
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
  parentPort.on("message", ({ id, text }) =>
    report(() => {
      asked.delete(id);
      unanswered -= 1;
      askHq();
      call("reply", text);
      checkDone();
    }),
  );
  call("run", fn, input);
  checkDone();
});
