import { toast } from "sonner";
import type { ModNode, ModProps, RunningMod } from "../types";
import { ALL_BROKEN, modServer, useMods } from "../useMods";
import { actions, onDataChange, reads } from "./sdk";
import workerSource from "./worker.js?raw";

const START_LIMIT_MS = 15_000;
const PING_MS = 2_000;
const SILENCE_LIMIT_MS = 8_000;
const GESTURE_MS = 10_000;
const CALLS_PER_SECOND = 50;
const MAX_WATCHES = 25;
const MAX_STYLES = 100;
/** One message of a mod, in characters. Pictures it draws are in there too. */
const MAX_MESSAGE = 5_000_000;
/** One of HQ's own variables, and a plain color, size or font for it. */
const STYLE_NAME = /^--b-[a-z0-9-]{1,60}$/;
const STYLE_VALUE = /^[\w\s#%.,()+/-]{1,120}$/;
/** These could make the browser ask another site for something. */
const STYLE_LOADS = /url|image|src/i;

/** What counts as the person using the mod, as opposed to passing over it. */
const GESTURES = new Set(["click", "change", "submit", "keydown", "drop"]);

interface Mount {
  component: string;
  props: ModProps;
  onTree: (tree: ModNode[]) => void;
}

interface Watch {
  read: () => unknown;
  /** What the mod was last told, and the value it was made from. */
  last: string;
  from?: unknown;
  /** Goes up with every reading, since answers from the server can overtake each
      other. Only the newest counts. */
  turn: number;
}

/**
 * One running mod: a sandboxed frame holding a worker, and every call it makes.
 *
 * Nothing here trusts the mod. Each call is checked against its permissions, and
 * anything done in the person's name needs them to have just used the mod.
 */
export class ModProcess {
  private frame: HTMLIFrameElement;
  private started = false;
  private stopped = false;
  private mounts = new Map<number, Mount>();
  private nextMount = 1;
  private watches = new Map<number, Watch>();
  private lastGesture = Number.NEGATIVE_INFINITY;
  private unansweredSince: number | null = null;
  private window = { start: 0, calls: 0 };
  private timers: ReturnType<typeof setTimeout>[] = [];
  private stopData: () => void;

  constructor(
    private mod: RunningMod,
    /** `broken` is the component that cannot be shown, or ALL_BROKEN. */
    private onProblem: (message: string, broken?: string) => void,
  ) {
    this.frame = document.createElement("iframe");
    this.frame.setAttribute("sandbox", "allow-scripts");
    this.frame.hidden = true;
    this.frame.title = "Mod sandbox";
    this.frame.src = `${import.meta.env.BASE_URL}mod-sandbox.html`;
    window.addEventListener("message", this.receive);
    document.body.append(this.frame);
    this.stopData = onDataChange(() => this.pushChanges());
    this.timers.push(
      setTimeout(() => {
        if (!this.started) this.fail("It did not start");
      }, START_LIMIT_MS),
      setInterval(() => this.checkAlive(), PING_MS),
    );
  }

  mount(mount: Mount) {
    const id = this.nextMount++;
    this.mounts.set(id, mount);
    if (this.started) this.sendMount(id, mount);
    return {
      update: (props: ModProps) => {
        mount.props = props;
        if (this.started) this.send({ kind: "props", mountId: id, props });
      },
      event: (type: string, handler: number, detail: unknown) => {
        if (GESTURES.has(type)) this.lastGesture = performance.now();
        this.send({ kind: "event", mountId: id, handler, detail });
      },
      unmount: () => {
        this.mounts.delete(id);
        this.send({ kind: "unmount", mountId: id });
      },
    };
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.send({ kind: "stop" });
    window.removeEventListener("message", this.receive);
    this.stopData();
    useMods.getState().setStyle(this.mod.id, {});
    for (const timer of this.timers) clearInterval(timer);
    for (const { onTree } of this.mounts.values()) onTree([]);
    // Removing the frame ends the worker, even one stuck in a loop.
    this.frame.remove();
  }

  private fail(message: string) {
    this.stop();
    this.onProblem(message, ALL_BROKEN);
  }

  private send(message: unknown) {
    this.frame.contentWindow?.postMessage(message, "*");
  }

  private sendMount(id: number, { component, props }: Mount) {
    this.send({ kind: "mount", mountId: id, component, props });
  }

  /* From the frame, which is HQ's own. */
  private receive = ({ source, data }: MessageEvent) => {
    if (source !== this.frame.contentWindow || this.stopped) return;
    if (data?.kind === "ready")
      this.send({
        kind: "start",
        // A function, so "$&" in the mod's code is not read as a pattern.
        program: workerSource.replace(
          "/* MOD CODE */",
          () => `${this.mod.manifest.code}\n`,
        ),
      });
    // The browser refused the code, or it failed where nothing in it could tell.
    else if (data?.kind === "error") this.report(data.message);
    else if (data?.kind === "said") this.hear(data.text);
  };

  /* From the mod, so it can be anything. */
  private hear(text: unknown) {
    if (typeof text !== "string" || text.length > MAX_MESSAGE)
      return this.fail(
        "It sent HQ too much at once, or something it cannot read",
      );
    let data: Record<string, unknown> | null;
    try {
      data = JSON.parse(text);
    } catch {
      return this.fail("It sent HQ something it cannot read");
    }
    switch (data?.kind) {
      case "started":
        this.started = true;
        for (const [id, mount] of this.mounts) this.sendMount(id, mount);
        break;
      case "tree":
        if (Array.isArray(data.tree))
          this.mounts.get(Number(data.mountId))?.onTree(data.tree);
        break;
      case "call":
        if (Array.isArray(data.args))
          void this.answer(Number(data.id), String(data.op), data.args);
        break;
      case "pong":
        this.unansweredSince = null;
        break;
      case "error":
        this.report(data.message, Number(data.mountId));
        break;
    }
  }

  private report(said: unknown, mountId?: number) {
    const message = String(said).slice(0, 500);
    if (!this.started) this.fail(message);
    else this.onProblem(message, this.mounts.get(mountId ?? 0)?.component);
  }

  private async answer(id: number, op: string, args: unknown[]) {
    try {
      const value = await this.run(op, args);
      this.send({ kind: "reply", id, value });
    } catch (err) {
      const error = err instanceof Error ? err.message : "That did not work";
      this.send({ kind: "reply", id, error });
    }
  }

  private async run(op: string, [first, second, third]: unknown[]) {
    this.countCall();
    const { mod } = this;
    const name = String(first);
    const input = (second ?? {}) as Record<string, unknown>;
    switch (op) {
      case "read":
        this.need(`read:${name}`, reads, name);
        return reads[name](mod, input);
      case "watch": {
        this.need(`read:${name}`, reads, name);
        if (this.watches.size >= MAX_WATCHES)
          throw new Error("This mod watches too much at once");
        const id = Number(third);
        const read = () => reads[name](mod, input);
        this.watches.set(id, { read, last: "", turn: 0 });
        try {
          await read();
        } catch (err) {
          this.watches.delete(id);
          throw err;
        }
        this.pushChanges();
        return;
      }
      case "unwatch":
        this.watches.delete(Number(first));
        return;
      case "do":
        this.need(`do:${name}`, actions, name);
        if (performance.now() - this.lastGesture > GESTURE_MS)
          throw new Error("This works only right after you click in the mod");
        return actions[name](mod, input);
      case "toast":
        toast.message(name.slice(0, 200));
        return;
      case "server":
        return modServer.call(mod, name, second);
      case "style.set":
        this.need("style");
        this.setStyle((first ?? {}) as Record<string, unknown>);
        return;
      case "style.clear":
        useMods.getState().setStyle(mod.id, {});
        return;
      case "storage.all":
        this.need("storage");
        return modServer.storage.all(mod);
      case "storage.get":
        this.need("storage");
        return modServer.storage.get(mod, name);
      case "storage.add":
        this.need("storage");
        return modServer.storage.add(mod, name, second);
      case "storage.set":
        this.need("storage");
        return modServer.storage.set(mod, name, second);
      case "storage.delete":
        this.need("storage");
        return modServer.storage.delete(mod, name);
      case "table.names":
        this.need("storage");
        return modServer.tables.names(mod);
      case "table.list":
        this.need("storage");
        return modServer.tables.list(
          mod,
          name,
          (second ?? {}) as Record<string, unknown>,
        );
      case "table.get":
        this.need("storage");
        return modServer.tables.get(mod, name, String(second ?? ""));
      case "table.count":
        this.need("storage");
        return modServer.tables.count(
          mod,
          name,
          second as Record<string, unknown> | undefined,
        );
      case "table.insert":
        this.need("storage");
        return modServer.tables.insert(
          mod,
          name,
          (second ?? {}) as Record<string, unknown>,
        );
      case "table.upsert":
        this.need("storage");
        return modServer.tables.upsert(
          mod,
          name,
          String(second ?? ""),
          (third ?? {}) as Record<string, unknown>,
        );
      case "table.delete":
        this.need("storage");
        return modServer.tables.delete(mod, name, String(second ?? ""));
      case "table.clear":
        this.need("storage");
        return modServer.tables.clear(mod, name);
      default:
        throw new Error(`There is no "${op}"`);
    }
  }

  private setStyle(wanted: Record<string, unknown>) {
    const next = { ...useMods.getState().styles[this.mod.id] };
    for (const [name, value] of Object.entries(wanted)) {
      const text = String(value);
      if (
        !STYLE_NAME.test(name) ||
        !STYLE_VALUE.test(text) ||
        STYLE_LOADS.test(text)
      )
        throw new Error(`"${name}: ${text}" cannot be set`);
      next[name] = text;
    }
    if (Object.keys(next).length > MAX_STYLES)
      throw new Error("The mod changes too many variables");
    useMods.getState().setStyle(this.mod.id, next);
  }

  private need(permission: string, table?: object, name = "") {
    if (table && !Object.hasOwn(table, name))
      throw new Error(`There is no "${name}"`);
    if (!this.mod.manifest.permissions.includes(permission))
      throw new Error(`The mod does not have the "${permission}" permission`);
  }

  private countCall() {
    const now = performance.now();
    if (now - this.window.start > 1000) this.window = { start: now, calls: 0 };
    this.window.calls += 1;
    if (this.window.calls > CALLS_PER_SECOND)
      throw new Error("The mod is asking for too much at once");
  }

  private pushChanges() {
    for (const [id, watch] of this.watches) {
      watch.turn += 1;
      const { turn } = watch;
      const push = (value: unknown) => {
        if (turn === watch.turn) this.push(id, watch, value);
      };
      // When it cannot be read, the channel, list or file is gone. The mod keeps what
      // it last showed.
      try {
        const value = watch.read();
        if (value instanceof Promise) value.then(push, () => {});
        else push(value);
      } catch {}
    }
  }

  private push(id: number, watch: Watch, value: unknown) {
    if (this.stopped || !this.watches.has(id)) return;
    if (watch.last && value === watch.from) return;
    watch.from = value;
    const next = JSON.stringify(value) ?? "null";
    if (next === watch.last) return;
    watch.last = next;
    this.send({ kind: "push", id, value });
  }

  /* Judged only while HQ is on screen, since browsers slow hidden pages down. */
  private checkAlive() {
    if (!this.started || document.hidden) {
      this.unansweredSince = null;
      return;
    }
    const now = performance.now();
    if (this.unansweredSince === null) this.unansweredSince = now;
    else if (now - this.unansweredSince > SILENCE_LIMIT_MS) {
      this.fail("It stopped responding, so HQ turned it off");
      return;
    }
    this.send({ kind: "ping" });
  }
}
