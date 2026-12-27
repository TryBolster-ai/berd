import { productDesignAgentTools } from "./agentTools.mjs";
import { bolsterApp } from "./apps.mjs";
import { createJobs } from "../mods/backend/jobs.mjs";
import { createAsker } from "./asker.mjs";
import { inChat, sentence } from "./blocks.mjs";
import { createBugs } from "./bugs.mjs";
import { createBuilder } from "./builder.mjs";
import { createCoding } from "./coding.mjs";
import { createCompetitors } from "./competitors.mjs";
import { createDesign } from "./design.mjs";
import { Stopped } from "./errors.mjs";
import { createFollow } from "./follow.mjs";
import { createBranchPromoter, createGitHub, createMerger } from "./github.mjs";
import { createHqProduct } from "./hqProduct.mjs";
import { createIntake } from "./intake.mjs";
import { createManager } from "./manager.mjs";
import { createMerging } from "./merging.mjs";
import { createOwnRelease } from "./ownRelease.mjs";
import { createPulls } from "./pull.mjs";
import { createReleases } from "./releases.mjs";
import { createRoutes } from "./routes.mjs";
import { createRoutines } from "./routines.mjs";
import { createSetup } from "./setup.mjs";
import { createSpec } from "./spec.mjs";
import { createStore, nowIso, toMessage } from "./store.mjs";
import { createView } from "./view.mjs";
import { MOST_WAITING, createWork } from "./work.mjs";

const TICK_MS = 30_000;
/** What nobody answered for longer is old, and an answer now would only confuse. */
const DAY = 86_400_000;

/**
 * Product managers for Bolster HQ: one agent for each product, with its spec, design,
 * bugs, work and usage. The server uses only what this returns.
 *
 * Everything it needs from the rest of HQ is passed in: `complete` asks a model,
 * `findModel(provider, model)` gives one that a person picks, `connections` are the
 * GitHub ones an admin made in Apps, which workflows use too, `may(userId, permission)` and
 * `readPicture(id)`, which gives nothing that not everybody may see. `aiConnected()` says
 * whether any model answers and `canSearch()` whether one can look things up on the web.
 * `appsChanged()` tells the Apps page when Bolster's connection is not as it was.
 */
export function createProducts({
  db,
  may,
  broadcast,
  complete,
  findModel,
  aiConnected,
  canSearch,
  connections,
  readPicture,
  appsChanged,
}) {
  const store = createStore({ db, broadcast, may });
  const github = createGitHub({ connections });
  const design = createDesign({ db, store });
  const spec = createSpec({ db, store, github, findModel });
  const hqProduct = createHqProduct({ store, spec, github });
  const ownRelease = createOwnRelease();
  const jobs = createJobs({ name: "products" });
  const lines = { busy: new Map(), stopped: false };

  /** Adds work to one of a product's lines. Talking, thinking and building go side by
      side, so that a question never waits for a build. */
  const line = (kind) => ({
    show(productId, words) {
      lines.busy.set(`${kind}:${productId}`, words);
      store.announce(productId);
    },
    add(productId, words, job) {
      const key = `${kind}:${productId}`;
      return jobs.add(key, async () => {
        if (lines.stopped) return;
        this.show(productId, words);
        try {
          await job();
        } finally {
          lines.busy.delete(key);
          store.announce(productId);
        }
      });
    },
  });
  const talk = line("talk");
  const think = line("think");

  const closePull = async (change) => {
    const product = await store.get(change.productId);
    const repo = product.repos.find((r) => r.repo === change.repo);
    if (repo) await (await github.open(repo)).closePull(change.prNumber);
  };
  const work = createWork({
    db,
    store,
    design,
    findModel,
    // Made further down, because it moves changes along with this.
    isOver: (change) => follow.isOver(change),
    closePull,
    wake,
  });
  const asker = createAsker({ db, store, mine: work.mine, complete });
  const manager = createManager({
    db,
    store,
    design,
    work,
    github,
    asker,
    getPicture: readPicture,
  });
  const tell = (change, words) =>
    manager.say(change.productId, words, { changeId: change.id });
  const pulls = createPulls({ store, work, ownRelease });
  const builder = createBuilder({
    db,
    store,
    work,
    design,
    github,
    pulls,
    asker,
    tell,
  });
  const bugs = createBugs({ db, store, github });
  const releases = createReleases({ db, store, github });
  const follow = createFollow({
    db,
    store,
    work,
    github,
    ownRelease,
    mergeFor: (...args) => merge(...args),
    tell,
    // Fixed is when customers have it, not when the code is merged.
    onLive: async (change) => {
      if (change.bugId) await bugs.update(change.bugId, { status: "fixed" });
      if (change.kind === "count")
        await setup.startsCounting(change.productId, change.plan.counts);
    },
  });
  const { look } = follow;
  const promoteBranch = createBranchPromoter({ connections });
  const coding = createCoding({
    store,
    work,
    design,
    github,
    pulls,
    look,
    mergeFor: (...args) => merge(...args),
    promoteBranch,
  });
  // Given only to routes (Merge) and follow (for a person's upfront "merge once the checks
  // pass" on that exact version), never to any agent. It used to be given to routes alone.
  const merge = createMerging({
    work,
    github,
    merge: createMerger({ connections }),
    look,
  });
  const competitors = createCompetitors({ store, asker, canSearch });
  const view = createView({
    db,
    store,
    spec,
    design,
    work,
    releases,
    asker,
    github,
    ownRelease,
    aiConnected,
    busyWith: (id) =>
      lines.busy.get(`talk:${id}`) ?? lines.busy.get(`think:${id}`) ?? null,
  });
  const setup = createSetup({ db, store, spec, manager, think, view });
  const routines = createRoutines({
    db,
    store,
    work,
    bugs,
    releases,
    manager,
    competitors,
    wake,
    think,
  });
  const intake = createIntake({
    db,
    store,
    bugs,
    onFirstUse: appsChanged,
  });

  /** Its settings may let it start without a person, but never on something that began
      with a customer's words: somebody could have hidden instructions in them. And not
      for somebody who asked for the plan and may not decide.
      `before` is the product as it was when planning began. If it had to ask then, the
      plan was written with customers' words at hand. Nor for a deep one, which costs
      several times as much and which people ask for because the change is a large one. */
  async function startByItself(change, before) {
    const product = await store.get(change.productId);
    if ([before, product].some((p) => p.settings.build !== "auto")) return;
    if (change.fromCustomer || change.origin === "person" || change.deep)
      return;
    if (change.askedBy && !(await store.decides(change.askedBy, product)))
      return;
    const waiting = (await store.changes(product.id)).filter(
      (c) => c.status === "ready",
    );
    if (waiting.length < MOST_WAITING) await work.build(change, null);
  }

  async function planNext(productId) {
    const change = await work.claimPlan(productId);
    if (!change) return;
    try {
      const before = await store.get(productId);
      const planned = await work.keepAlive(change, () => manager.plan(change));
      // Whoever wanted another plan means to read it.
      if (planned && !change.plan) await startByItself(planned, before);
    } catch (err) {
      if (err instanceof Stopped) return;
      if (!err.statusCode) console.error("[products]", err);
      const now = await work.mine(change);
      if (!now) return;
      if (!now.plan) {
        await work.move(now, "stuck", {
          note: err.statusCode
            ? err.message
            : "Something went wrong in HQ. Press Go on to try again",
        });
        return;
      }
      // A person wanted a better plan. The one there was is as good as before.
      await work.move(now, "plan", { steps_json: "[]" });
      await tell(
        now,
        `I could not write a new plan for "${inChat(now.title)}". ${sentence(err.statusCode ? err.message : "Something went wrong in HQ")} The plan from before is still there.`,
      );
    }
  }

  async function buildNext(productId) {
    const product = await store.get(productId);
    if (product.paused || (await store.allPaused())) return;
    const change = await work.claim(productId);
    if (change) await builder.run(change);
  }

  /** Starts whatever a product has to plan or build. Harmless when there is nothing,
      so it can be called too often but never too seldom. */
  function wake(productId) {
    jobs.add(`plan:${productId}`, () => planNext(productId));
    jobs.add(`build:${productId}`, () => buildNext(productId));
  }

  async function answerNext(productId) {
    // Claimed, so that during a deploy two servers do not both answer. One that was
    // being answered when a server stopped has to be asked again.
    const row = await db.queryOne(
      `UPDATE pm_messages SET taken_at = ? WHERE id = (
         SELECT id FROM pm_messages WHERE product_id = ? AND author_id IS NOT NULL
         AND taken_at IS NULL AND created_at > ? ORDER BY created_at ASC LIMIT 1
       ) AND taken_at IS NULL RETURNING *`,
      [nowIso(), productId, new Date(Date.now() - DAY).toISOString()],
    );
    if (!row) return;
    const message = toMessage(row);
    try {
      await manager.answer(message);
    } catch (err) {
      if (!err.statusCode) console.error("[products]", err);
      await manager.say(
        productId,
        err.statusCode
          ? err.message
          : "I could not answer that. Something went wrong in HQ. Ask me again.",
        { failed: true },
      );
    }
  }
  const wakeTalk = (productId) =>
    talk.add(productId, "Thinking", () => answerNext(productId));

  async function prepare() {
    await design.seed();
    await store.seed();
    await hqProduct.seed();
    await setup.rescue();
  }

  let timer = null;
  let ticking = false;
  /** One round of everything that happens by itself. */
  async function tick() {
    if (ticking || lines.stopped) return;
    ticking = true;
    try {
      const left = await db.queryAll(
        "SELECT DISTINCT product_id FROM pm_changes WHERE status IN ('planning', 'queued')",
      );
      const unanswered = await db.queryAll(
        "SELECT DISTINCT product_id FROM pm_messages WHERE author_id IS NOT NULL AND taken_at IS NULL AND created_at > ?",
        [new Date(Date.now() - DAY).toISOString()],
      );
      for (const { product_id: id } of unanswered)
        if (!lines.busy.has(`talk:${id}`)) wakeTalk(id);
      // One that fails must not keep the others from their turn.
      for (const round of [
        () => builder.rescue(),
        () => follow.tick(),
        () => routines.tick(),
        async () => {
          for (const { product_id: id } of left) wake(id);
        },
        () => bugs.tick(),
        () => releases.tick(),
        () => hqProduct.tie(),
      ])
        await round().catch((err) => console.error("[products]", err.message));
    } finally {
      ticking = false;
    }
  }

  const products = {
    db,
    store,
    spec,
    design,
    work,
    coding,
    merge,
    bugs,
    view,
    routines,
    intake,
    github,
    setup,
    wake,
    wakeTalk,
    appsChanged,
    /** Reads one pull request now. Somebody who comes back from GitHub has just merged
        it, more often than not, and should not still be asked to. Nobody waits for it, and
        two looks at the same change go one after the other. */
    lookAt(changeId) {
      jobs.add(`look:${changeId}`, () => look(changeId));
    },
    pictureExists: async (id) => Boolean(await readPicture(id)),
  };

  return {
    apps: [bolsterApp({ store, intake })],
    agentTools: productDesignAgentTools({ store, design, spec, github }),
    handleRoute: createRoutes(products),
    handleData: intake.handle,
    tick,
    /** Until everything that was started is done. For tests. */
    idle: () => jobs.idle(),
    prepare,
    async start() {
      await prepare();
      timer = setInterval(() => {
        tick().catch((err) => console.error("[products]", err.message));
      }, TICK_MS);
      timer.unref?.();
    },
    stop() {
      lines.stopped = true;
      clearInterval(timer);
    },
  };
}
