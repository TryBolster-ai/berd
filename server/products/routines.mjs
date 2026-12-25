import { inChat } from "./blocks.mjs";
import { ProductError } from "./errors.mjs";
import { judge } from "./impact.mjs";
import { nextRun, ROUTINES } from "./schedule.mjs";
import { nowIso } from "./store.mjs";
import { MOST_WAITING } from "./work.mjs";

/** What a product manager waits for before it begins the next one. Not for what a person
    codes: that takes as long as they like, and some of it is never sent. */
const IN_FLIGHT = ["planning", "plan", "queued", "building"];
const percent = (from, to) => Math.round((to / from - 1) * 100);
const list = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What a product manager does by itself, and when. */
export function createRoutines({
  db,
  store,
  work,
  bugs,
  releases,
  manager,
  competitors,
  wake,
  think,
}) {
  /** Plans the next fix, unless enough waits already. A plan nobody reads is worth
      nothing, so there is one open fix at a time. */
  async function planNextFix(product) {
    const changes = await store.changes(product.id);
    const waiting = changes.filter((c) => c.status === "ready").length;
    if (waiting >= MOST_WAITING)
      return `${list(waiting, "finished change")} wait for you, so it starts nothing new`;
    if (changes.some((c) => c.bugId && IN_FLIGHT.includes(c.status))) return "";
    // One that was planned before and dropped is a person's answer.
    const bug = (await store.bugs(product.id)).find(
      (b) => b.status === "open" && !changes.some((c) => c.bugId === b.id),
    );
    if (!product.repos.some((r) => r.access === "change")) return "";
    if (!bug) return planOwnIdea(product, changes);
    await work.create(product, {
      kind: "fix",
      status: "planning",
      origin: "bug",
      bugId: bug.id,
      fromCustomer: bug.fromCustomer,
      title: bug.title,
      problem: "",
    });
    wake(product.id);
    return `It plans a fix for "${inChat(bug.title)}"`;
  }

  /** Without a bug to fix it goes on with its own newest idea, but only when it may
      build without asking. Otherwise a person picks from the suggestions. */
  async function planOwnIdea(product, changes) {
    if (product.settings.build !== "auto") return "";
    if (
      changes.some((c) => c.origin === "idea" && IN_FLIGHT.includes(c.status))
    )
      return "";
    // One made while it had to ask came from customers' words too, and waits for a
    // person. So does a deep one, because of what it costs.
    const idea = changes.find(
      (c) => c.status === "suggested" && !c.fromCustomer && !c.deep,
    );
    if (!idea) return "";
    await work.plan(idea, product, null);
    return `It plans its own idea "${inChat(idea.title)}"`;
  }

  const jobs = {
    /** No model is asked for this one. It is counting, and a machine counts better. */
    async check(product, last) {
      await bugs.tick();
      const open = (await store.bugs(product.id)).filter(
        (b) => b.status === "open",
      );
      const fresh = open.filter((b) => last && b.reportedAt > last);
      const ready = (await store.changes(product.id)).filter(
        (c) => c.status === "ready",
      );
      const next = await planNextFix(product);
      const words = [
        fresh.length &&
          `${list(fresh.length, "new bug")}: ${fresh
            .slice(0, 5)
            .map((b) => inChat(b.title))
            .join("; ")}`,
        next,
        ready.length &&
          !next.includes("wait for you") &&
          `${list(ready.length, "finished change")} to look at: ${ready.map((c) => inChat(c.title)).join("; ")}`,
      ].filter(Boolean);
      // Nothing to say is said in the settings, and not in the chat each morning.
      if (words.length) await manager.say(product.id, words.join(".\n\n"));
      return words.join(". ") || "Nothing new";
    },

    async suggest(product) {
      const words = await manager.suggest(product.id);
      await manager.say(product.id, words);
      return words;
    },

    async usage(product) {
      const usage = await store.usage(product.id);
      const [before, now] = [usage.slice(-9, -5), usage.slice(-5, -1)];
      const sum = (weeks, key) => weeks.reduce((t, w) => t + w[key], 0);
      const words = [];
      if (before.length < 4 || now.length < 4)
        words.push(
          "Usage is not measured for eight full weeks yet, so there is nothing to compare",
        );
      else {
        const change = (key) =>
          sum(before, key)
            ? `${percent(sum(before, key), sum(now, key))}%`
            : "not known";
        words.push(
          `Over four weeks: people ${change("people")}, uses ${change("uses")}`,
        );
      }
      const released = await releases.list(product.id);
      for (const release of released) {
        const {
          verdict,
          before: b,
          after: a,
        } = judge(release, {
          releases: released,
          usage,
          now: Date.now(),
        });
        // Each release is judged once, in the first round after its fourth week.
        const age = Date.now() - Date.parse(release.at);
        if (age > 70 * 86_400_000 || !["worked", "worse"].includes(verdict))
          continue;
        const line = `"${inChat(release.title)}" ${verdict === "worked" ? "worked" : "made things worse"}: ${b.people} to ${a.people} people a week, ${b.usesEach} to ${a.usesEach} uses each`;
        words.push(line);
        const known = (await store.lessons(product.id)).some((l) =>
          l.text.startsWith(line.slice(0, 60)),
        );
        if (!known) await store.addLesson(product.id, line, "the usage graph");
      }
      await manager.say(product.id, words.join(".\n\n"));
      return words.join(". ");
    },

    async competitors(product) {
      const words = await competitors.check(product.id, (step) =>
        think.show(product.id, step),
      );
      await manager.say(product.id, words);
      return words;
    },
  };

  async function run(product, kind, last) {
    let note;
    try {
      note = await jobs[kind](product, last);
    } catch (err) {
      if (!err.statusCode) console.error("[products]", err);
      note = `Did not work: ${err.statusCode ? err.message : "something went wrong in HQ"}`;
    }
    await db.exec(
      "UPDATE pm_routines SET last_at = ?, last_note = ? WHERE product_id = ? AND kind = ?",
      [nowIso(), note.slice(0, 600), product.id, kind],
    );
    store.announce(product.id);
  }
  const start = (product, kind, last) =>
    think.add(product.id, ROUTINES[kind].name, () => run(product, kind, last));

  return {
    async runNow(product, kind) {
      if (!Object.hasOwn(ROUTINES, kind))
        throw new ProductError("There is no such routine", 404);
      const row = await db.queryOne(
        "SELECT last_at FROM pm_routines WHERE product_id = ? AND kind = ?",
        [product.id, kind],
      );
      start(product, kind, row?.last_at ?? null);
    },

    /** Starts what is due. A server that was off for days runs each once, not once for
        every day it missed. */
    async tick(now = new Date()) {
      const due = await db.queryAll(
        `SELECT r.* FROM pm_routines r JOIN pm_products p ON p.id = r.product_id
         WHERE r.enabled = 1 AND r.next_at <= ? AND p.stage = 'on' AND p.paused = 0`,
        [now.toISOString()],
      );
      if (!due.length || (await store.allPaused())) return;
      for (const row of due) {
        const next = nextRun(row.kind, {
          time: row.time,
          timezone: row.timezone,
          after: now,
          last: now.toISOString(),
        });
        // Whoever moves it on runs it. During a deploy two servers see it is due.
        const mine = await db.queryOne(
          "UPDATE pm_routines SET next_at = ? WHERE product_id = ? AND kind = ? AND next_at = ? RETURNING kind",
          [next, row.product_id, row.kind, row.next_at],
        );
        if (mine) start(await store.get(row.product_id), row.kind, row.last_at);
      }
    },
  };
}
