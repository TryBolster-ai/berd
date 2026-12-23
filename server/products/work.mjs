import { readPicks } from "./agents.mjs";
import { ProductError, Stopped } from "./errors.mjs";
import { needed, newId, nowIso, text, toChange } from "./store.mjs";

/** Finished and waiting for a person. More than this, and it starts nothing itself. */
export const MOST_WAITING = 3;
/** What nobody can take back any more. */
const DONE = ["merged", "live", "dropped"];

const HEARTBEAT_MS = 30_000;
/** Without a heartbeat since then, the server that worked on it is gone. */
export const goneSince = () => new Date(Date.now() - 150_000).toISOString();
/** To be planned from the beginning, by the next server that is free. The steps of a try
    before would look as if they were done. */
const FROM_THE_START = { heartbeat_at: null, steps_json: "[]" };
const taken = () => [nowIso(), newId("claim")];

/**
 * How far a change may go until it stops and asks. It is counted from each time a person
 * presses a button that sets it to work, so what a button may cost is the same whatever
 * was spent before. Work that starts by itself never gets more.
 */
const freshLimit = ({ settings }, change) => ({
  limit_usd:
    change.costUsd +
    (change.deep ? settings.deepLimitUsd : settings.changeLimitUsd),
});

/**
 * Every change on its way from an idea to customers having it:
 *
 *   suggested -> planning -> plan -> queued -> building -> ready -> merged -> live
 *
 * with `stuck` for one that stopped and says why, and `dropped`. This is the only place
 * that moves one along. A person approves and a person merges; what builds it is told
 * through `wake`.
 *
 * A change is made the usual way, by one agent with a second one that checks it, or
 * `deep`, where several plan it apart from each other and several check it.
 */
export function createWork({ db, store, design, findModel, wake, closePull }) {
  /** Writes `values` where `where` holds, and gives the change as it is then, or null. */
  async function update(values, where, args) {
    const all = { ...values, updated_at: nowIso() };
    const row = await db.queryOne(
      `UPDATE pm_changes SET ${Object.keys(all)
        .map((n) => `${n} = ?`)
        .join(", ")} WHERE ${where} RETURNING *`,
      [...Object.values(all), ...args],
    );
    return row ? toChange(row) : null;
  }
  const set = (id, values) => update(values, "id = ?", [id]);
  /** Only while it is where it was read, and in the same hands. */
  const updateSame = (change, values) =>
    update(values, "id = ? AND status = ? AND claim = ?", [
      change.id,
      change.status,
      change.claim,
    ]);

  /** Moves a change only if nobody else did since it was read. Two people may press at
      once, and a build may end while somebody stops it. Whoever had it lets go: only
      taking it on, in `claim` and `claimPlan`, puts it in somebody's hands. */
  async function move(change, status, values = {}) {
    const moved = await updateSame(change, { ...values, status, claim: "" });
    if (!moved)
      throw new ProductError("It moved on meanwhile. Look at it again", 409);
    store.announce(change.productId);
    return moved;
  }

  /**
   * The change as it is now, for whoever took it on. null when that is over: somebody
   * stopped or dropped it, or asked for it again since, and then it may already be in the
   * hands of another server.
   *
   * A database that does not answer is an error and not null, or a moment without it
   * would end the work as if somebody had pressed Stop: without a word, and with all that
   * was paid for so far lost.
   */
  async function mine(change) {
    const row = await db.queryOne(
      "SELECT * FROM pm_changes WHERE id = ? AND status = ? AND claim = ?",
      [change.id, change.status, change.claim],
    );
    return row ? toChange(row) : null;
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
    mine,
    mayBuild,

    /** Adds a line to what people see it doing, and writes `more` with it. Only for
        whoever still has the change: anybody else is told here to stop. */
    async step(change, words, more = {}) {
      const now = await mine(change);
      if (!now) throw new Stopped();
      const steps = now.steps.map((s) =>
        s.state === "now" ? { ...s, state: "done" } : s,
      );
      // Reading twenty files is one step to whoever watches.
      if (steps.at(-1)?.text === words) steps.pop();
      steps.push({ text: words, state: "now" });
      const kept = await updateSame(change, {
        ...more,
        steps_json: JSON.stringify(steps.slice(-40)),
      });
      if (!kept) throw new Stopped();
      store.announce(change.productId);
    },

    /**
     * Keeps what a build has just put on GitHub. Also when somebody pressed Stop in that
     * moment, or the pull request would be lost and Go on would open a second one. What
     * a person asked for since then stays, and is built next.
     *
     * false when the change was dropped or is in other hands by now, so that a pull
     * request that was opened for it is nobody's. Also when it was merged meanwhile: what
     * is kept of it then is what customers get, not what came after.
     */
    async sent(change, values) {
      const kept = await update(
        values,
        `id = ? AND claim IN (?, '') AND status NOT IN (${DONE.map(() => "?")})`,
        [change.id, change.claim, ...DONE],
      );
      if (!kept) return false;
      await update({ task: "" }, "id = ? AND task = ?", [
        change.id,
        change.task,
      ]);
      // After Stop no step follows that would tell the screens of it.
      store.announce(change.productId);
      return true;
    },

    /** Whether several agents make this change, and the models picked for it alone. Not
        while they are at it, because that would swap them halfway. */
    async choose(change, { deep = change.deep, agents }) {
      mustBe(change, ["suggested", "plan", "stuck"], "Changing how it is made");
      const picks = await readPicks(agents, findModel);
      return move(change, change.status, {
        agents_json: JSON.stringify({ ...change.agents, ...picks }),
        deep: deep ? 1 : 0,
      });
    },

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

    /** Asks for a plan, or for a new one in place of the one there is. Who asked first is
        kept: it goes on by itself only for somebody who may decide. */
    async plan(change, product, userId) {
      mustBe(change, ["suggested", "plan"], "Planning");
      const planning = await move(change, "planning", {
        note: "",
        ...FROM_THE_START,
        asked_by: change.askedBy ?? userId,
        ...freshLimit(product, change),
      });
      wake(change.productId);
      return planning;
    },

    /** `userId` is null when its settings let it start by itself. It then has only what
        planning left over. */
    async build(change, userId) {
      mustBe(change, ["plan"], "Building");
      const product = await store.get(change.productId);
      await mayBuild(product, change.kind);
      const queued = await move(change, "queued", {
        approved_by: userId,
        approved_at: nowIso(),
        mockup_id: await design.ofChange(change.id),
        note: "",
        ...(userId && freshLimit(product, change)),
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
      // As it was when it was dropped: a build may have opened one since it was read.
      if (dropped.prNumber) await closePull(dropped);
      return dropped;
    },

    /** Another round on the same pull request, with the mock-up as it is now. Whoever
        asks for it sees that one beside the change. */
    async revise(change, wanted) {
      mustBe(change, ["ready", "stuck"], "Changing it");
      const task = needed(wanted, "What to change", 4_000);
      const product = await store.get(change.productId);
      await mayBuild(product, change.kind);
      const queued = await move(change, "queued", {
        task: `A person looked at this change and asks: ${task}`,
        mockup_id: await design.ofChange(change.id),
        note: "",
        repairs: 0,
        restarts: 0,
        ...freshLimit(product, change),
      });
      wake(change.productId);
      return queued;
    },

    /** Back to the agent with what the tests said. */
    async repair(change, values) {
      await move(change, "queued", values);
      wake(change.productId);
    },

    /** A new plan that is stopped leaves the one from before. */
    async stop(change, name) {
      mustBe(change, ["planning", "queued", "building"], "Stopping");
      return change.status === "planning" && change.plan
        ? move(change, "plan", { steps_json: "[]" })
        : move(change, "stuck", { note: `${name} stopped it` });
    },

    /** Goes on where it stopped. */
    async goOn(change, product) {
      mustBe(change, ["stuck"], "Going on");
      if (!change.plan) {
        const planning = await move(change, "planning", {
          note: "",
          ...FROM_THE_START,
          ...freshLimit(product, change),
        });
        wake(change.productId);
        return planning;
      }
      await mayBuild(product, change.kind);
      const queued = await move(change, "queued", {
        note: "",
        restarts: 0,
        repairs: 0,
        ...freshLimit(product, change),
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
          "UPDATE pm_changes SET status = 'building', heartbeat_at = ?, claim = ?, updated_at = ? WHERE id = ? RETURNING *",
          [...taken(), nowIso(), next.id],
        );
        return toChange(row);
      });
    },

    /** A change to plan, claimed like one to build. */
    async claimPlan(productId) {
      const row = await db.queryOne(
        `UPDATE pm_changes SET heartbeat_at = ?, claim = ? WHERE id = (
           SELECT id FROM pm_changes WHERE product_id = ? AND status = 'planning'
           AND (heartbeat_at IS NULL OR heartbeat_at < ?)
           ORDER BY created_at ASC, id ASC LIMIT 1
         ) AND (heartbeat_at IS NULL OR heartbeat_at < ?) RETURNING *`,
        [...taken(), productId, goneSince(), goneSince()],
      );
      return row ? toChange(row) : null;
    },

    /** Shows other servers that this one is still at it, until `job` is over. */
    async keepAlive(change, job) {
      const beat = setInterval(() => {
        db.exec(
          "UPDATE pm_changes SET heartbeat_at = ? WHERE id = ? AND claim = ?",
          [nowIso(), change.id, change.claim],
        ).catch(() => {});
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
