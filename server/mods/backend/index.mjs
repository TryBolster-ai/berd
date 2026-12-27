import crypto from "node:crypto";
import { matchesCron } from "../../services/cron.mjs";
import { ModError } from "../errors.mjs";
import { createHost } from "./host.mjs";
import { createJobs } from "./jobs.mjs";
import { createKeys } from "./keys.mjs";
import { runInSandbox } from "./sandbox.mjs";
import { createTurns } from "./turns.mjs";

/** What a page may hand to a function. Many can be waiting for their turn. */
const MAX_INPUT = 250_000;
const KEPT_RUNS = 50;
const SHOWN_RUNS = 8;
/** Runs a person set off on a page, and those that happen by themselves. */
const ALIKE = {
  page: "trigger_kind = 'page'",
  alone: "trigger_kind <> 'page'",
};
const FAILURES_TO_PAUSE = 5;
const CALLS_PER_MINUTE = 60;
const HOOKS_PER_MINUTE = 120;
const TICK_MS = 30_000;

/** What another tool sent, or null when it is not JSON. The mod gets the text too. */
const parsed = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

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
  files,
  storage,
  tables,
  findLive,
  announce,
}) {
  const keys = createKeys({ vault });
  const takeTurn = createTurns();
  const jobs = createJobs();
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
    // Counted apart, so that a page in use does not push out what went wrong at
    // night, when nobody was there to see it.
    const alike = trigger === "page" ? ALIKE.page : ALIKE.alone;
    await db.exec(
      `DELETE FROM hq_mod_runs WHERE mod_id = ? AND ${alike} AND id NOT IN (
         SELECT id FROM hq_mod_runs WHERE mod_id = ? AND ${alike}
         ORDER BY started_at DESC, id DESC LIMIT ${KEPT_RUNS})`,
      [modId, modId],
    );
  };
  /** The last of each kind, newest first. */
  const runsOf = async (modId) =>
    (
      await Promise.all(
        Object.values(ALIKE).map((alike) =>
          db.queryAll(
            `SELECT * FROM hq_mod_runs WHERE mod_id = ? AND ${alike}
             ORDER BY started_at DESC, id DESC LIMIT ${SHOWN_RUNS}`,
            [modId],
          ),
        ),
      )
    )
      .flat()
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .map((r) => ({
        id: r.id,
        trigger: r.trigger_kind,
        fn: r.fn,
        error: r.error,
        log: r.log,
        startedAt: r.started_at,
        ms: r.ms,
      }));

  const run = async ({
    manifest,
    space,
    lane,
    isDraft,
    fn,
    input,
    trigger,
    user,
    userId,
  }) => {
    if (!manifest.server?.functions.includes(fn))
      throw new ModError(`The mod has no server function "${fn}"`, 404);
    // Being told to come back later is HQ's doing. It is not kept as a run.
    const leave = await takeTurn(lane, { isDraft });
    const startedAt = Date.now();
    try {
      const { value, log } = await runInSandbox({
        code: manifest.server.code,
        fn,
        input: input ?? null,
        context: { user: user ?? null, trigger, now: now() },
        host: createHost({
          db,
          broadcast,
          complete,
          lists,
          files,
          keys,
          storage,
          tables,
          manifest,
          space,
          userId,
        }),
      });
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
      leave();
    }
  };

  /* Nobody waits for these, so what goes wrong is kept with the mod. One that
     fails several times in a row stops by itself. Only the version that ran is
     counted and paused: a newer one starts with a clean slate. */
  const countFailure = async (mod, message) => {
    const paused = await db.queryOne(
      `UPDATE hq_mods SET failures = failures + 1,
         paused_reason = CASE WHEN failures + 1 >= ${FAILURES_TO_PAUSE} THEN ? ELSE NULL END
       WHERE id = ? AND live_version_id = ? AND paused_reason IS NULL
       RETURNING paused_reason`,
      [
        `It failed ${FAILURES_TO_PAUSE} times in a row: ${message}`,
        mod.id,
        mod.live_version_id,
      ],
    );
    if (paused?.paused_reason) announce(mod.id);
  };

  /**
   * Has a mod run something by itself, when its turn comes. `pick` finds the
   * function in what is live by then: the mod may be off, paused or another version
   * after waiting. `readInput` makes the input then, from the `size` characters that
   * wait: a delivery taken apart takes many times the memory of its text. Returns
   * false when too much is waiting.
   */
  const runAlone = (modId, trigger, pick, readInput, size) =>
    jobs.add(
      modId,
      async () => {
        const live = await findLive(modId);
        const fn = live?.manifest.server && pick(live.manifest.server);
        if (!fn || live.mod.paused_reason) return;
        try {
          await run({
            manifest: live.manifest,
            space: modId,
            // Apart from what pages call, so a busy page cannot turn it away.
            lane: `alone:${modId}`,
            fn,
            input: readInput(),
            trigger,
            userId: live.publishedBy,
          });
        } catch (err) {
          return countFailure(live.mod, err.message);
        }
        await db.exec(
          "UPDATE hq_mods SET failures = 0 WHERE id = ? AND live_version_id = ? AND failures > 0",
          [modId, live.mod.live_version_id],
        );
      },
      size,
    );

  let timer = null;
  return {
    keys,

    /** A page's `hq.server(fn, input)`. */
    async call({ manifest, space, isDraft, fn, input, user }) {
      allow(`call:${space}:${user.id}`, CALLS_PER_MINUTE);
      if (JSON.stringify(input ?? null).length > MAX_INPUT)
        throw new ModError("That is too much to send at once");
      const work = run({
        manifest,
        space,
        lane: isDraft ? `drafts:${user.id}` : space,
        isDraft,
        fn: String(fn),
        input,
        trigger: "page",
        user,
        userId: user.id,
      });
      active.add(work);
      try {
        return await work;
      } finally {
        active.delete(work);
      }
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
      if (!live?.manifest.server?.webhook) return false;
      allow(`hook:${row.id}`, HOOKS_PER_MINUTE);
      if (live.mod.paused_reason) throw new ModError("This mod is paused", 503);
      const { raw } = delivery;
      const read = () => ({ body: parsed(raw), ...delivery });
      const pick = (server) => server.webhook;
      if (!runAlone(row.id, "webhook", pick, read, raw.length))
        throw new ModError("This mod has too much waiting", 503);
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
        for (const { name, cron } of live?.manifest.server?.schedules ?? []) {
          if (!matchesCron(cron, utc)) continue;
          const mine = await db.queryOne(
            "INSERT INTO wf_claims (id, created_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
            [`mod:${id}:${name}:${minute}`, now()],
          );
          if (!mine) continue;
          const pick = ({ schedules }) =>
            schedules.find((s) => s.name === name)?.fn;
          if (!runAlone(id, "schedule", pick, () => ({ schedule: name })))
            console.error(`[mods] ${id} has too much waiting to run "${name}"`);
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
        runs: await runsOf(space),
      };
    },

    async forget(space, actorId) {
      await keys.forget(space, actorId);
      await storage.clear(space);
      await tables?.clear(space);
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
      await jobs.idle();
    },
  };
}
