import crypto from "node:crypto";
import { matchesCron } from "../../services/routineEngine.mjs";
import { ModError } from "../errors.mjs";
import { createHost } from "./host.mjs";
import { createKeys } from "./keys.mjs";
import { runInSandbox } from "./sandbox.mjs";

const KEPT_RUNS = 50;
const FAILURES_TO_PAUSE = 5;
const CALLS_PER_MINUTE = 60;
const HOOKS_PER_MINUTE = 120;
const TICK_MS = 30_000;

/**
 * The part of a mod that runs on HQ's server: functions its page calls, work on a
 * schedule, and a web address other tools can send to.
 *
 * A draft's functions run only when its author's page calls them, with keys and
 * data of their own. Schedules and the address belong to the published mod.
 *
 * `findLive(id)` gives `{ mod, manifest, publishedBy }`, or null when the mod is
 * off, gone or not published.
 */
export function createBackend({
  db,
  vault,
  broadcast,
  complete,
  lists,
  storage,
  findLive,
  announce,
}) {
  const keys = createKeys({ vault });
  const active = new Set();
  const now = () => new Date().toISOString();

  // Per process. It holds back a loop, and is no exact limit.
  const recent = new Map();
  const allow = (key, max) => {
    const minute = Math.floor(Date.now() / 60_000);
    const seen = recent.get(key);
    const count = seen?.minute === minute ? seen.count + 1 : 1;
    recent.set(key, { minute, count });
    if (recent.size > 5_000)
      for (const [k, v] of recent) if (v.minute !== minute) recent.delete(k);
    if (count > max)
      throw new ModError("This mod is used too often. Wait a minute", 429);
  };

  const record = async (modId, { trigger, fn, startedAt, error, log }) => {
    await db.exec(
      `INSERT INTO hq_mod_runs (id, mod_id, trigger_kind, fn, error, log, started_at, ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `mr-${crypto.randomUUID()}`,
        modId,
        trigger,
        fn,
        error ?? null,
        log || null,
        new Date(startedAt).toISOString(),
        Date.now() - startedAt,
      ],
    );
    await db.exec(
      `DELETE FROM hq_mod_runs WHERE mod_id = ? AND id NOT IN (
         SELECT id FROM hq_mod_runs WHERE mod_id = ? ORDER BY started_at DESC, id DESC LIMIT ${KEPT_RUNS})`,
      [modId, modId],
    );
  };
  const runsOf = async (modId, limit) =>
    (
      await db.queryAll(
        `SELECT * FROM hq_mod_runs WHERE mod_id = ? ORDER BY started_at DESC, id DESC LIMIT ${Number(limit)}`,
        [modId],
      )
    ).map((r) => ({
      id: r.id,
      trigger: r.trigger_kind,
      fn: r.fn,
      error: r.error,
      log: r.log,
      startedAt: r.started_at,
      ms: r.ms,
    }));

  const run = async ({ manifest, space, fn, input, trigger, user, userId }) => {
    if (!manifest.server?.functions.includes(fn))
      throw new ModError(`The mod has no server function "${fn}"`, 404);
    const startedAt = Date.now();
    const work = runInSandbox({
      code: manifest.server.code,
      fn,
      input: input ?? null,
      context: { user: user ?? null, trigger, now: now() },
      host: createHost({
        db,
        broadcast,
        complete,
        lists,
        keys,
        storage,
        manifest,
        space,
        userId,
      }),
    });
    active.add(work);
    try {
      const { value, log } = await work;
      await record(space, { trigger, fn, startedAt, log });
      return value;
    } catch (err) {
      await record(space, {
        trigger,
        fn,
        startedAt,
        log: err.log,
        error: err.message,
      });
      throw err;
    } finally {
      active.delete(work);
    }
  };

  /* Nobody waits for these, so what goes wrong is kept with the mod. One that
     keeps failing stops by itself. */
  const runAlone = async (
    { mod, manifest, publishedBy },
    fn,
    trigger,
    input,
  ) => {
    try {
      await run({
        manifest,
        space: mod.id,
        fn,
        input,
        trigger,
        userId: publishedBy,
      });
    } catch (err) {
      const last = (await runsOf(mod.id, KEPT_RUNS))
        .filter((r) => r.trigger !== "page")
        .slice(0, FAILURES_TO_PAUSE);
      if (last.length === FAILURES_TO_PAUSE && last.every((r) => r.error)) {
        await db.exec("UPDATE hq_mods SET paused_reason = ? WHERE id = ?", [
          `It failed ${FAILURES_TO_PAUSE} times in a row: ${err.message}`,
          mod.id,
        ]);
        announce(mod.id);
      }
    }
  };
  const track = (work) => {
    active.add(work);
    work
      .catch((err) => console.error("[mods]", err.message))
      .finally(() => active.delete(work));
  };

  let timer = null;
  return {
    keys,

    /** A page's `hq.server(fn, input)`. */
    async call({ manifest, space, fn, input, user }) {
      allow(`call:${space}:${user.id}`, CALLS_PER_MINUTE);
      return run({
        manifest,
        space,
        fn: String(fn),
        input,
        trigger: "page",
        user,
        userId: user.id,
      });
    },

    /**
     * Something sent to a mod's web address. Answers before the mod has run, so a
     * slow mod does not make the sender try again.
     */
    async receive(token, delivery) {
      const row = await db.queryOne(
        "SELECT id FROM hq_mods WHERE hook_token = ?",
        [token],
      );
      const live = row && (await findLive(row.id));
      const fn = live?.manifest.server?.webhook;
      if (!fn) return false;
      allow(`hook:${row.id}`, HOOKS_PER_MINUTE);
      if (live.mod.paused_reason) throw new ModError("This mod is paused", 503);
      track(runAlone(live, fn, "webhook", delivery));
      return true;
    },

    /** Starts what is due. Every server looks, and one gets to do it. */
    async tick(at = new Date()) {
      const minute = at.toISOString().slice(0, 16);
      const utc = new Date(at.getTime() + at.getTimezoneOffset() * 60_000);
      for (const { id } of await db.queryAll(
        "SELECT id FROM hq_mods WHERE enabled = 1 AND live_version_id IS NOT NULL AND paused_reason IS NULL",
      )) {
        const live = await findLive(id);
        for (const { name, cron, fn } of live?.manifest.server?.schedules ??
          []) {
          if (!matchesCron(cron, utc)) continue;
          const mine = await db.queryOne(
            "INSERT INTO wf_claims (id, created_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
            [`mod:${id}:${name}:${minute}`, now()],
          );
          if (mine) track(runAlone(live, fn, "schedule", { schedule: name }));
        }
      }
    },

    async describe({ mod, manifest, space, isDraft }) {
      const server = manifest?.server;
      return {
        keys: server ? await keys.describe(space, server.keys) : [],
        schedules: server?.schedules ?? [],
        hookToken: !isDraft && server?.webhook ? mod.hook_token : null,
        paused: isDraft ? null : (mod.paused_reason ?? null),
        runs: await runsOf(space, 10),
      };
    },

    /** The web address is made once, so it stays the same over new versions. */
    prepare: (modId) =>
      db.exec(
        "UPDATE hq_mods SET paused_reason = NULL, hook_token = COALESCE(hook_token, ?) WHERE id = ?",
        [crypto.randomBytes(20).toString("hex"), modId],
      ),

    async forget(space, actorId) {
      await keys.forget(space, actorId);
      await storage.clear(space);
      await db.exec("DELETE FROM hq_mod_runs WHERE mod_id = ?", [space]);
    },

    start() {
      timer = setInterval(() => {
        this.tick().catch((err) => console.error("[mods]", err.message));
      }, TICK_MS);
      timer.unref?.();
    },
    stop: () => clearInterval(timer),
    async idle() {
      while (active.size > 0) await Promise.allSettled([...active]);
    },
  };
}
