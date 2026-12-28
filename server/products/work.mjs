import {
  LONGEST,
  lacksManager,
  waitsForTests,
} from "../shared/products/changes.mjs";
import { readPicks } from "./agents.mjs";
import { branchOf } from "./branch.mjs";
import { ProductError, Stopped } from "./errors.mjs";
import { needed, neededLine, newId, nowIso, text, toChange } from "./store.mjs";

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
/** Whoever goes on with a change makes another version of it, and nobody merged that one
    or asked for it to merge once the checks pass. A name stays behind when somebody pressed
    Merge and GitHub never got to hear of it, and it used to be shown for what somebody else
    merged on GitHub later. */
const NOT_MERGED = { merged_by: null, merge_when_ready_by: null };
/** The same as columns, for a person who takes one on. */
const takenBy = (coder) => {
  const [heartbeat, claim] = taken();
  return {
    ...NOT_MERGED,
    heartbeat_at: heartbeat,
    claim,
    coder_json: JSON.stringify(coder),
    steps_json: "[]",
    note: "",
  };
};

/** The checks of a change while GitHub runs its tests. */
export const withTestsWaiting = (checks) => [
  { id: "tests", text: "Tests on GitHub", detail: "", state: "waiting" },
  ...checks.filter((c) => c.id !== "tests"),
];
/** And while HQ's agent is at it, which `waitsForTests` tells from that by this. */
const withoutTestsWaiting = (checks) =>
  checks.filter((c) => c.id !== "tests" || c.state !== "waiting");

/** Somebody pressed Merge, and GitHub has not answered yet. Only while the server that
    asked it can still be there, so that a restart in that moment blocks nobody for long. */
const isBeingMerged = ({ status, claim, heartbeatAt }) =>
  status === "ready" && Boolean(claim) && heartbeatAt > goneSince();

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
 * A person can make one on their own computer instead, with the agent they like. It is
 * `coding` then, and goes on as `building` once it is sent, where it waits for the tests
 * like any other. It has a status of its own because `building` blocks the product's
 * queue, and what is left there too long is given to HQ's own agent, which costs money.
 *
 * One pair of hands for each change: whoever takes it on gets a new claim, and the one
 * before is told so with their next step.
 *
 * A change is made the usual way, by one agent with a second one that checks it, or
 * `deep`, where several plan it apart from each other and several check it.
 */
export function createWork({
  db,
  store,
  design,
  findModel,
  wake,
  isOver,
  closePull,
}) {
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
  /** Only while it is where it was read, and in the same hands. */
  const updateSame = (change, values) =>
    update(values, "id = ? AND status = ? AND claim = ?", [
      change.id,
      change.status,
      change.claim,
    ]);

  /** Moves a change only if nobody else did since it was read. Two people may press at
      once, and a build may end while somebody stops it. Whoever had it lets go: only
      taking it on puts it in somebody's hands, which is `claim` and `claimPlan` for a
      server, and `code` and `merging` for a person. */
  async function move(change, status, values = {}) {
    const moved = await updateSame(change, { claim: "", ...values, status });
    if (!moved)
      throw new ProductError("It moved on meanwhile. Look at it again", 409);
    store.announce(change.productId);
    return moved;
  }

  /** Gives it to HQ's own agent, also when a person had it on their computer. */
  async function hand(change, status, values) {
    const handed = await move(change, status, {
      ...NOT_MERGED,
      ...values,
      coder_json: null,
    });
    wake(change.productId);
    return handed;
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

  /** What a person presses waits until a merge is through. Nobody could explain a change
      that was dropped and that customers have all the same. */
  const mustNotBeMerging = (change) => {
    if (isBeingMerged(change))
      throw new ProductError(
        "Somebody is merging it right now. Look again in a moment",
        409,
      );
  };
  const mustBe = (change, statuses, what) => {
    mustNotBeMerging(change);
    if (!statuses.includes(change.status))
      throw new ProductError(`${what} is not possible now`, 409);
  };

  /** Whether HQ may build this now, or an error that says why not. None of it holds for a
      person who codes, because it limits what HQ does by itself. */
  async function mayBuild(product, change) {
    if (product.paused || (await store.allPaused()))
      throw new ProductError("It is paused. Let it go on first", 409);
    if (lacksManager(product, change))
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
    move,
    mine,
    mayBuild,

    /** Other checks, without moving it. null when it moved on since it was read, and what
        was found out about it then no longer counts. */
    async check(change, checks) {
      const kept = await updateSame(change, {
        checks_json: JSON.stringify(checks),
      });
      if (kept) store.announce(change.productId);
      return kept;
    },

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
     * is kept of it then is what customers get, not what came after. And when its tests
     * are done already, which happens when the same was sent twice.
     */
    async sent(change, values) {
      const kept = await update(
        values,
        `id = ? AND claim IN (?, '') AND status NOT IN (${DONE.map(() => "?")}, 'ready')`,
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

    /** From here on GitHub's tests decide, whoever wrote it. It keeps its claim until they
        are done, though nobody works on it now: whoever had it before may still be sending,
        and `sent` tells by the claim that this one is not theirs. */
    waitForTests(change, checks) {
      return this.step(change, "GitHub runs the tests", {
        status: "building",
        checks_json: JSON.stringify(withTestsWaiting(checks)),
        ready_at: null,
        // When the wait began, for giving up on tests that never come.
        heartbeat_at: nowIso(),
      });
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

    async rename(change, title) {
      const nextTitle = neededLine(title, "A title", LONGEST.title);
      return move(change, change.status, { title: nextTitle });
    },

    /** `coder` is a person who begins it on their own computer. It is theirs from the
        start then, without a moment in which somebody else could take it. `attempt` is the
        press of Start it came from, of which there can be only one. */
    async create(product, input) {
      const now = nowIso();
      const id = newId("change");
      const title = neededLine(input.title, "A title", LONGEST.title);
      const values = {
        id,
        product_id: product.id,
        kind: input.kind ?? "change",
        status: input.status,
        title,
        origin: input.origin,
        from_customer: input.fromCustomer ? 1 : 0,
        asked_by: input.askedBy ?? null,
        bug_id: input.bugId ?? null,
        undoes: input.undoes ?? null,
        problem: text(input.problem, 1_000),
        solution: text(input.solution, 1_000),
        proof: text(input.proof, 1_000),
        plan_json: JSON.stringify(input.plan ?? null),
        approved_by: input.approvedBy ?? null,
        approved_at: input.approvedBy ? now : null,
        repo: input.repo ?? null,
        steps_json: "[]",
        checks_json: "[]",
        files_json: "[]",
        cost_usd: 0,
        limit_usd: product.settings.changeLimitUsd,
        task: input.task ?? "",
        repairs: 0,
        restarts: 0,
        note: "",
        created_at: now,
        updated_at: now,
        ...(input.coder && {
          ...takenBy(input.coder),
          branch: branchOf(product, { id, title }),
          attempt: input.attempt,
        }),
      };
      const names = Object.keys(values);
      await db.exec(
        `INSERT INTO pm_changes (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
        Object.values(values),
      );
      store.announce(product.id);
      return store.change(id);
    },

    /** Whether a person may make this one on their own computer now, or go on with it.
        While it waits for the tests too, because somebody who sees a mistake then should
        not have to wait half an hour. Not while HQ's agent is at it: two would write to
        the same branch. */
    mayCode(change, { reopen = false } = {}) {
      mustNotBeMerging(change);
      if (DONE.includes(change.status)) {
        if (reopen && (change.status === "merged" || change.status === "live"))
          return;
        throw new ProductError(
          change.status === "dropped"
            ? "It was dropped. Start a new change"
            : "It is merged already. Start a new change",
          409,
        );
      }
      const free = ["suggested", "plan", "stuck", "ready", "coding"];
      if (!free.includes(change.status) && !waitsForTests(change))
        throw new ProductError(
          "The product manager is working on it. Stop it first",
          409,
        );
    },

    /**
     * A person takes it to their own computer. Pressing that is the approval, if nobody
     * gave one yet. `coder` is `{ personId, harness }`.
     *
     * Somebody who had it before loses it here, also when that is the same person on
     * another computer. There is no time after which it is taken away by itself: a closed
     * laptop is normal, and what is on it is not sent yet.
     *
     * With `reopen: true` on a merged/live change, continues right inside the same session
     * on a fresh branch so the person keeps their conversation and agent context.
     */
    async code(change, coder, { repo, branch, reopen = false }) {
      this.mayCode(change, { reopen });
      const reopening =
        reopen && (change.status === "merged" || change.status === "live");
      return move(change, "coding", {
        ...takenBy(coder),
        repo,
        branch,
        mockup_id: await design.ofChange(change.id),
        ready_at: null,
        ...(reopening
          ? {
              pr_number: null,
              pr_url: "",
              sha: "",
              checks_json: "[]",
              merged_at: null,
              merge_when_ready_by: null,
              note: "",
            }
          : {}),
        ...(change.approvedBy
          ? {}
          : { approved_by: coder.personId, approved_at: nowIso() }),
      });
    },

    /** Asks for a plan, or for a new one in place of the one there is. Who asked first is
        kept: it goes on by itself only for somebody who may decide. */
    async plan(change, product, userId) {
      mustBe(change, ["suggested", "plan"], "Planning");
      return hand(change, "planning", {
        note: "",
        ...FROM_THE_START,
        asked_by: change.askedBy ?? userId,
        ...freshLimit(product, change),
      });
    },

    /** `userId` is null when its settings let it start by itself. It then has only what
        planning left over. */
    async build(change, userId) {
      mustBe(change, ["plan"], "Building");
      const product = await store.get(change.productId);
      await mayBuild(product, change);
      return hand(change, "queued", {
        approved_by: userId,
        approved_at: nowIso(),
        mockup_id: await design.ofChange(change.id),
        note: "",
        ...(userId && freshLimit(product, change)),
      });
    },

    /** Asks GitHub first. Somebody may have merged it there, or here in a moment in which
        the answer got lost, and HQ has not looked since. It used to be dropped all the
        same, and then nobody saw any more that customers have it. */
    async drop(seen, why) {
      mustNotBeMerging(seen);
      const change =
        !DONE.includes(seen.status) &&
        seen.prNumber !== null &&
        (await isOver(seen))
          ? await store.change(seen.id)
          : seen;
      // Also when it was closed on GitHub: that is what was wanted.
      if (change.status === "dropped") return change;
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
      await mayBuild(product, change);
      return hand(change, "queued", {
        task: `A person looked at this change and asks: ${task}`,
        mockup_id: await design.ofChange(change.id),
        note: "",
        repairs: 0,
        restarts: 0,
        ...freshLimit(product, change),
      });
    },

    /** Back to the agent with what the tests said. */
    repair: (change, values) => hand(change, "queued", values),

    /** A new plan that is stopped leaves the one from before. What a person coded stays on
        their computer, and on its branch as far as they sent it. */
    async stop(change, name) {
      mustBe(change, ["planning", "queued", "building", "coding"], "Stopping");
      return change.status === "planning" && change.plan
        ? move(change, "plan", { steps_json: "[]" })
        : move(change, "stuck", { note: `${name} stopped it` });
    },

    /** Goes on where it stopped. */
    async goOn(change, product) {
      mustBe(change, ["stuck"], "Going on");
      if (!change.plan) {
        // One that a person began themselves has no plan either, in any product.
        if (lacksManager(product, change))
          throw new ProductError("Finish setting it up first", 409);
        return hand(change, "planning", {
          note: "",
          ...FROM_THE_START,
          ...freshLimit(product, change),
        });
      }
      await mayBuild(product, change);
      return hand(change, "queued", {
        note: "",
        restarts: 0,
        repairs: 0,
        ...freshLimit(product, change),
      });
    },

    /** Pressing Undo is the approval. It opens a pull request like any other. */
    async undo(change, product, userId) {
      mustBe(change, ["merged", "live"], "Undoing");
      const twice = await db.queryOne(
        "SELECT id FROM pm_changes WHERE undoes = ? AND status <> 'dropped'",
        [change.id],
      );
      if (twice) throw new ProductError("It is being undone already", 409);
      await mayBuild(product, { kind: "undo" });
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

    /**
     * Whether a person may merge it, or an error in words. `sha` is what they had on the
     * screen, and only exactly that is merged: what came to it since was seen by nobody.
     * `anyway` is their second yes, for when not every check is right.
     */
    mayMerge(change, { sha, anyway }) {
      if (["merged", "live"].includes(change.status))
        throw new ProductError("It is merged already", 409);
      if (!(anyway === true && waitsForTests(change)))
        mustBe(change, ["ready"], "Merging");
      if (sha !== change.sha)
        throw new ProductError(
          "There is a newer version of it now. Look at that one first",
          409,
        );
      const open = change.checks.filter((c) => c.state !== "ok");
      if (open.length && anyway !== true)
        throw new ProductError(
          `Not everything is checked and right: ${open.map((c) => c.text).join(", ")}. Say that you want to merge it anyway`,
          409,
        );
    },

    /** Somebody pressed Merge. Who it was is written before GitHub is asked, so that it is
        known also when its answer never comes or HQ is restarted in that moment. */
    async merging(change, personId) {
      if (!waitsForTests(change)) mustBe(change, ["ready"], "Merging");
      const [heartbeat, claim] = taken();
      return move(change, change.status, {
        heartbeat_at: heartbeat,
        claim,
        merged_by: personId,
      });
    },

    /** GitHub did not merge it, so nobody did. Also when somebody merged it on GitHub in
        that moment and it moved on since. */
    async notMerged(change) {
      const kept = await update(
        { claim: "", merged_by: null },
        "id = ? AND merged_by = ? AND claim IN (?, '')",
        [change.id, change.mergedBy, change.claim],
      );
      if (kept) store.announce(change.productId);
    },

    /** Whether a merge was begun that never got an answer. */
    mergeWasLost: (change) =>
      (change.status === "ready" ||
        (waitsForTests(change) && Boolean(change.mergedBy))) &&
      Boolean(change.claim) &&
      !isBeingMerged(change),

    /** The next thing to build for a product, claimed so that no other server builds
        it as well. null when there is none, or something is being built. What a person
        coded and sent is not: it has its own branch and never comes back to HQ's agent. An
        undo used to wait until the tests of whatever anybody had sent were through.

        One that was stopped while its tests ran still has a check that waits for them. It
        is taken away here and not when the change is put in line, because a build that was
        stopped can write one after that, see `sent`. */
    async claim(productId) {
      return db.transaction(async (tx) => {
        const rows = await tx.queryAll(
          `SELECT * FROM pm_changes WHERE product_id = ? AND status IN ('queued', 'building')
           ORDER BY created_at ASC, id ASC${tx.rowLock}`,
          [productId],
        );
        const all = rows.map(toChange);
        const isBeingBuilt = (c) =>
          c.status === "building" && !(c.coder && waitsForTests(c));
        if (all.some(isBeingBuilt)) return null;
        const order = ["undo", "count", "fix", "change"];
        const [next] = all
          .filter((c) => c.status === "queued")
          .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
        if (!next) return null;
        const row = await tx.queryOne(
          "UPDATE pm_changes SET status = 'building', heartbeat_at = ?, claim = ?, checks_json = ?, updated_at = ? WHERE id = ? RETURNING *",
          [
            ...taken(),
            JSON.stringify(withoutTestsWaiting(next.checks)),
            nowIso(),
            next.id,
          ],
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
