/* The inside of a mod's sandbox: h, hq and mod, as the writer's guide in
   server/mods/prompt.mjs describes them. HQ loads this file as text and puts the
   mod's own code after it. Components draw plain data, never real elements. */
((scope, run) => {
  const say = scope.postMessage.bind(scope);
  /* As text, which is all HQ takes. An object can hold the same part a million times
     and still be small to send, and drawing one like that ended the whole tab. */
  const post = (message) => say(JSON.stringify(message));
  // The page's policy already blocks requests. This only gives a clear error.
  for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"])
    scope[name] = undefined;
  scope.importScripts = undefined;

  const components = new Map();
  const mounts = new Map();
  const calls = new Map();
  const watches = new Map();
  const stops = [];
  let nextId = 1;

  /* `about` names the mount the error keeps from being shown. After any other error
     HQ keeps showing the mod, unless it had not started yet. */
  const report = (err, about) =>
    post({ kind: "error", message: String(err?.message ?? err), ...about });
  const guard = (fn, about) => {
    try {
      const result = fn();
      if (typeof result?.then === "function")
        result.then(undefined, (err) => report(err));
      return result;
    } catch (err) {
      report(err, about);
    }
  };
  scope.addEventListener("unhandledrejection", (e) => report(e.reason));

  // Many states often change together, so drawing waits until they all have.
  let queued = false;
  const redraw = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      for (const mount of mounts.values()) draw(mount);
    });
  };

  const h = (type, props, ...children) =>
    typeof type === "function"
      ? type({ ...props, children })
      : { type: String(type), props: props ?? {}, children };

  const toData = (node, handlers) => {
    if (Array.isArray(node)) return node.flatMap((n) => toData(n, handlers));
    if (node === null || node === undefined || typeof node === "boolean")
      return [];
    if (typeof node !== "object") return [String(node)];
    const props = {};
    const on = {};
    for (const [key, value] of Object.entries(node.props)) {
      if (typeof value === "function") on[key] = handlers.push(value) - 1;
      else if (value !== undefined && value !== null) props[key] = value;
    }
    return [
      { type: node.type, props, on, children: toData(node.children, handlers) },
    ];
  };

  const draw = (mount) =>
    guard(
      () => {
        const handlers = [];
        const tree = toData(mount.render?.(), handlers);
        mount.handlers = handlers;
        post({ kind: "tree", mountId: mount.id, tree });
      },
      { mountId: mount.id },
    );

  const call = (op, ...args) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      calls.set(id, { resolve, reject });
      // What was left out stays left out. As text it would turn into null.
      while (args.length > 0 && args.at(-1) === undefined) args.pop();
      post({ kind: "call", id, op, args });
    });

  const hq = {
    read: (what, query = {}) => call("read", what, query),
    watch(what, query, callback) {
      const id = nextId++;
      watches.set(id, callback);
      guard(() => call("watch", what, query ?? {}, id));
      return () => {
        watches.delete(id);
        guard(() => call("unwatch", id));
      };
    },
    do: (action, args = {}) => call("do", action, args),
    toast: (text) => void guard(() => call("toast", String(text))),
    server: (fn, input) => call("server", String(fn), input),
    style: {
      set: (variables) => call("style.set", variables),
      clear: () => call("style.clear"),
    },
    storage: {
      all: () => call("storage.all"),
      get: async (key) => (await call("storage.get", key)) ?? undefined,
      add: (key, n = 1) => call("storage.add", key, n),
      set: (key, value) => call("storage.set", key, value),
      delete: (key) => call("storage.delete", key),
    },
    tables: () => call("table.names"),
    table: (name) => ({
      list: (query = {}) => call("table.list", String(name), query),
      get: (id) => call("table.get", String(name), String(id)),
      count: (where) => call("table.count", String(name), where),
      insert: (row) => call("table.insert", String(name), row),
      upsert: (id, row) => call("table.upsert", String(name), String(id), row),
      delete: (id) => call("table.delete", String(name), String(id)),
      clear: () => call("table.clear", String(name)),
    }),
  };

  const mod = {
    component: (name, setup) => void components.set(name, setup),
    state(value) {
      return {
        get value() {
          return value;
        },
        set value(next) {
          value = next;
          redraw();
        },
      };
    },
    onStop: (fn) => void stops.push(fn),
  };

  const receive = {
    mount({ mountId, component, props }) {
      const mount = { id: mountId, props: { ...props }, handlers: [] };
      mounts.set(mountId, mount);
      guard(
        () => {
          const setup = components.get(component);
          if (!setup) throw new Error(`There is no component "${component}"`);
          mount.render = setup(mount.props);
          if (typeof mount.render !== "function")
            throw new Error(
              `"${component}" must return a function that draws it`,
            );
        },
        { mountId },
      );
      if (mount.render) draw(mount);
    },
    props({ mountId, props }) {
      const mount = mounts.get(mountId);
      if (!mount) return;
      // The same object, so a component that kept its props sees the new ones.
      for (const key of Object.keys(mount.props)) delete mount.props[key];
      Object.assign(mount.props, props);
      draw(mount);
    },
    unmount: ({ mountId }) => void mounts.delete(mountId),
    event({ mountId, handler, detail }) {
      const fn = mounts.get(mountId)?.handlers[handler];
      if (fn) guard(() => fn(detail));
    },
    reply({ id, value, error }) {
      const waiting = calls.get(id);
      calls.delete(id);
      if (error === undefined) waiting?.resolve(value);
      else waiting?.reject(new Error(error));
    },
    push({ id, value }) {
      const callback = watches.get(id);
      if (callback) guard(() => callback(value));
    },
    ping: () => post({ kind: "pong" }),
    stop() {
      for (const fn of stops) guard(fn);
    },
  };
  scope.addEventListener("message", ({ data }) => receive[data.kind]?.(data));

  guard(() => run(h, hq, mod));
  post({ kind: "started" });
  // biome-ignore lint/correctness/noUnusedFunctionParameters: used by the mod's code
})(self, (h, hq, mod) => {
  /* MOD CODE */
});
