import { ProductError } from "./errors.mjs";
import { needed, newId, nowIso, text, toChange } from "./store.mjs";

/** Finished and waiting for a person. More than this, and it starts nothing itself. */
export const MOST_WAITING = 3;
/** What nobody can take back any more. */
const DONE = ["merged", "live", "dropped"];

const HEARTBEAT_MS = 30_000;
/** Without a heartbeat since then, the server that worked on it is gone. */
export const goneSince = () => new Date(Date.now() - 150_000).toISOString();

/**
 * Every change on its way from an idea to customers having it:
 *
 *   suggested -> planning -> plan -> queued -> building -> ready -> merged -> live
 *
 * with `stuck` for one that stopped and says why, and `dropped`. This is the only place
 * that moves one along. A person approves and a person merges; what builds it is told
 * through `wake`.
 */
export function createWork({ db, store, design, wake, closePull }) {
  const set = async (id, values) => {
    const names = Object.keys(values);
    await db.exec(
      `UPDATE pm_changes SET ${names.map((n) => `${n} = ?`).join(", ")}, updated_at = ? WHERE id = ?`,
      [...Object.values(values), nowIso(), id],
    );
  };

  /** Moves a change only if it is still where it was read. Two people may press at
      once, and a build may end while somebody stops it. */
  async function move(change, status, values = {}) {
    const names = Object.keys(values);
    const row = await db.queryOne(
      `UPDATE pm_changes SET ${["status", "updated_at", ...names].map((n) => `${n} = ?`).join(", ")}
       WHERE id = ? AND status = ? RETURNING *`,
      [status, nowIso(), ...Object.values(values), change.id, change.status],
    );
    if (!row)
      throw new ProductError("It moved on meanwhile. Look at it again", 409);
    store.announce(change.productId);
    return toChange(row);
  }

  const mustBe = (change, statuses, what) => {
    if (!statuses.includes(change.status))
      throw new ProductError(`${what} is not possible now`, 409);
  };

  /** Whether HQ may build this now, or an error that says why not. */
  async function mayBuild(product, kind) {
    if (product.paused || (await store.allPaused()))
      throw new ProductError("It is paused. Let it go on first", 409);
    // Counting comes first, or nobody could say what a change did.
    if (product.stage !== "on" && kind !== "count")
      throw new ProductError(
        "Finish setting up this product manager first",
        409,
      );
    if (!product.repos.some((r) => r.access === "change"))
      throw new ProductError(
        "None of its repos may be changed. Change that in its settings",
        409,
      );
  }

  return {
    set,
    move,
    mayBuild,

    async create(product, input) {
      const now = nowIso();
      const id = newId("change");
      await db.exec(
        `INSERT INTO pm_changes
         (id, product_id, kind, status, title, origin, from_customer, asked_by, bug_id,
          undoes, problem, solution, proof, plan_json, approved_by, approved_at, repo,
          steps_json, checks_json, files_json, cost_usd, limit_usd, task, repairs,
          restarts, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', '[]', 0, ?, ?, 0, 0, '', ?, ?)`,
        [
          id,
          product.id,
          input.kind ?? "change",
          input.status,
          needed(input.title, "A title", 160),
          input.origin,
          input.fromCustomer ? 1 : 0,
          input.askedBy ?? null,
          input.bugId ?? null,
          input.undoes ?? null,
          text(input.problem, 1_000),
          text(input.solution, 1_000),
          text(input.proof, 1_000),
          JSON.stringify(input.plan ?? null),
          input.approvedBy ?? null,
          input.approvedBy ? now : null,
          input.repo ?? null,
          product.settings.changeLimitUsd,
          input.task ?? "",
          now,
          now,
        ],
      );
      store.announce(product.id);
      return store.change(id);
    },

    /** Asks for a plan. Anybody may, because a plan changes nothing. Who asked is kept:
        it goes on by itself only for somebody who may decide. */
    async plan(change, userId) {
      mustBe(change, ["suggested"], "Planning");
      const planning = await move(change, "planning", {
        note: "",
        heartbeat_at: null,
        asked_by: userId,
      });
      wake(change.productId);
      return planning;
    },

    /** `userId` is null when its settings let it start by itself. */
    async build(change, userId) {
      mustBe(change, ["plan"], "Building");
      await mayBuild(await store.get(change.productId), change.kind);
      const queued = await move(change, "queued", {
        approved_by: userId,
        approved_at: nowIso(),
        mockup_id: await design.ofChange(change.id),
        note: "",
      });
      wake(change.productId);
      return queued;
    },

    async drop(change, why) {
      if (DONE.includes(change.status))
        throw new ProductError("It is merged already. Undo it instead", 409);
      // First here: a pull request that stays open can be closed by hand, but a build
      // that goes on after "Drop it" cannot be explained.
      const dropped = await move(change, "dropped", { note: text(why, 500) });
      if (change.prNumber) await closePull(change);
      return dropped;
    },

    /** Another round on the same pull request, with the mock-up as it is now. Whoever
        asks for it sees that one beside the change. */
    async revise(change, wanted) {
      mustBe(change, ["ready", "stuck"], "Changing it");
      const task = needed(wanted, "What to change", 4_000);
      await mayBuild(await store.get(change.productId), change.kind);
      const queued = await move(change, "queued", {
        task: `A person looked at this change and asks: ${task}`,
        mockup_id: await design.ofChange(change.id),
        note: "",
        repairs: 0,
        restarts: 0,
      });
      wake(change.productId);
      return queued;
    },

    /** Back to the agent with what the tests said. */
    async repair(change, values) {
      await move(change, "queued", values);
      wake(change.productId);
    },

    async stop(change, name) {
      mustBe(change, ["queued", "building"], "Stopping");
      return move(change, "stuck", { note: `${name} stopped it` });
    },

    /** Goes on where it stopped, with as much again to spend. */
    async goOn(change, product) {
      mustBe(change, ["stuck"], "Going on");
      if (!change.plan) {
        const planning = await move(change, "planning", {
          note: "",
          heartbeat_at: null,
          limit_usd: change.costUsd + product.settings.changeLimitUsd,
        });
        wake(change.productId);
        return planning;
      }
      await mayBuild(product, change.kind);
      const queued = await move(change, "queued", {
        note: "",
        restarts: 0,
        repairs: 0,
        limit_usd: change.costUsd + product.settings.changeLimitUsd,
      });
      wake(change.productId);
      return queued;
    },

    /** Pressing Undo is the approval. It opens a pull request like any other. */
    async undo(change, product, userId) {
      mustBe(change, ["merged", "live"], "Undoing");
      const twice = await db.queryOne(
        "SELECT id FROM pm_changes WHERE undoes = ? AND status <> 'dropped'",
        [change.id],
      );
      if (twice) throw new ProductError("It is being undone already", 409);
      await mayBuild(product, "undo");
      const undo = await this.create(product, {
        kind: "undo",
        status: "queued",
        title: `Undo: ${change.title}`,
        origin: "person",
        askedBy: userId,
        approvedBy: userId,
        undoes: change.id,
        repo: change.repo,
        plan: {
          why: `Somebody wants to go back to how it was before "${change.title}"`,
          what: "Everything that change did is taken back",
          mustStay: ["What other changes did since then"],
          workedIf: "It works as it did before that change",
        },
      });
      wake(product.id);
      return undo;
    },

    /** The next thing to build for a product, claimed so that no other server builds
        it as well. null when there is none, or something is being built. */
    async claim(productId) {
      return db.transaction(async (tx) => {
        const rows = await tx.queryAll(
          `SELECT * FROM pm_changes WHERE product_id = ? AND status IN ('queued', 'building')
           ORDER BY created_at ASC, id ASC${tx.rowLock}`,
          [productId],
        );
        if (rows.some((r) => r.status === "building")) return null;
        const order = ["undo", "count", "fix", "change"];
        const [next] = rows
          .map(toChange)
          .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
        if (!next) return null;
        const row = await tx.queryOne(
          "UPDATE pm_changes SET status = 'building', heartbeat_at = ?, updated_at = ? WHERE id = ? RETURNING *",
          [nowIso(), nowIso(), next.id],
        );
        return toChange(row);
      });
    },

    /** A change to plan, claimed like one to build. */
    async claimPlan(productId) {
      const row = await db.queryOne(
        `UPDATE pm_changes SET heartbeat_at = ? WHERE id = (
           SELECT id FROM pm_changes WHERE product_id = ? AND status = 'planning'
           AND (heartbeat_at IS NULL OR heartbeat_at < ?)
           ORDER BY created_at ASC, id ASC LIMIT 1
         ) AND (heartbeat_at IS NULL OR heartbeat_at < ?) RETURNING *`,
        [nowIso(), productId, goneSince(), goneSince()],
      );
      return row ? toChange(row) : null;
    },

    /** Shows other servers that this one is still at it, until `job` is over. */
    async keepAlive(changeId, job) {
      const beat = setInterval(() => {
        db.exec("UPDATE pm_changes SET heartbeat_at = ? WHERE id = ?", [
          nowIso(),
          changeId,
        ]).catch(() => {});
      }, HEARTBEAT_MS);
      beat.unref?.();
      try {
        return await job();
      } finally {
        clearInterval(beat);
      }
    },

    /** Each with its mock-up: while it is built the one that was approved, and otherwise
        the newest, which is what the next press of a button approves. */
    async withMockups(productId, changes) {
      const newest = new Map();
      for (const m of await design.mockups(productId))
        if (m.changeId && !m.turnedDown) newest.set(m.changeId, m.id);
      return changes.map((c) => ({
        ...c,
        mockupId: ["plan", "ready", "stuck"].includes(c.status)
          ? (newest.get(c.id) ?? null)
          : (c.mockupId ?? newest.get(c.id) ?? null),
      }));
    },
  };
}
