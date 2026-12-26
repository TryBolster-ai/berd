import { lacksManager, waitsForTests } from "../shared/products/changes.mjs";
import { inChat } from "./blocks.mjs";
import { nowIso, toChange } from "./store.mjs";
import { failingByItself, namesOf, wordsOfTests } from "./testResults.mjs";

const MINUTE = 60_000;
/** A repo without any tests says nothing at all, so waiting has to end somewhere. */
const NO_TESTS_MS = 10 * MINUTE;
const TOO_LONG_MS = 3 * 60 * MINUTE;
/** What waits for a person changes seldom, and GitHub allows 5,000 questions an hour. */
const SELDOM_MS = 5 * MINUTE;
const MOST_REPAIRS = 1;
/** Where something can still happen on GitHub. While a person codes as well: somebody may
    merge or close the pull request of what they sent before. */
const WATCHED = ["building", "coding", "ready", "stuck", "merged"];

/* What HQ finds out about a pull request that waits for a person, beside its tests. */
const fits = ({ coder }) => ({
  id: "fits",
  text: "Fits the newest code",
  state: "problem",
  detail: `Somebody else changed the same lines since. ${coder ? "Go on with it on your computer to bring it up to date" : "Ask for a change to have it brought up to date"}`,
});
const NOTHING_ADDED = {
  id: "same",
  text: "Nothing was added since it was checked",
  state: "problem",
  detail:
    "Somebody pushed to its branch on GitHub. Go on with it on your computer and send it, so that all of it is checked",
};
/** `failed` is there when tests failed: each by its name, and whether it is because of the
    change. The words name only some of them, and what was found out has to stay with all. */
const testsCheck = ({ state, detail, failed }) => ({
  id: "tests",
  text: "Tests on GitHub",
  state,
  detail,
  failed,
});

const failing = (tests) => `Failing: ${namesOf(tests)}`;
const failingAnyway = (tests) =>
  `Failing, but also without this change: ${namesOf(tests)}`;

/** The checks with one of them as it is now, in the place it had, or without it when it is
    null. */
const withCheck = (checks, id, now) =>
  checks.some((c) => c.id === id)
    ? checks.flatMap((c) => (c.id === id ? (now ?? []) : c))
    : [...checks, ...(now ? [now] : [])];

/**
 * Watches each pull request until customers have it: what the tests say, who merged it,
 * and when customers have it. That is when the live branch holds it, and for HQ itself when
 * a server with it runs.
 */
export function createFollow({
  db,
  store,
  work,
  github,
  ownRelease,
  mergeFor,
  tell,
  onLive,
}) {
  const looked = new Map();

  /** The repo of a change with GitHub for it, or null when it is no longer tied to the
      product. */
  async function reach(change) {
    const product = await store.get(change.productId);
    const repo = product.repos.find((r) => r.repo === change.repo);
    return repo ? { product, repo, client: await github.open(repo) } : null;
  }

  /**
   * What GitHub's tests say about a change now, as its check. `own` are those that fail
   * because of it. `patience` is there while that may still change by itself: so long is
   * worth waiting for before a person gets the change as it is.
   */
  async function testsOf(change, { client, repo }) {
    const found = (state, detail, more) => ({
      state,
      detail,
      own: [],
      patience: 0,
      ...more,
    });
    const checks = await client.checks(change.sha);
    if (!checks.length)
      return found("unknown", "GitHub ran no tests for this change", {
        patience: NO_TESTS_MS,
      });
    const running = checks.filter((c) => !c.done);
    if (running.length)
      return found("waiting", `Still running: ${namesOf(running)}`, {
        patience: TOO_LONG_MS,
      });
    const failed = checks.filter((c) => c.failed);
    if (failed.length) {
      const known = change.checks.find((c) => c.id === "tests");
      const own = await failingByItself(client, failed, repo.baseBranch, known);
      const about = {
        own,
        failed: failed.map((c) => ({ name: c.name, isOwn: own.includes(c) })),
      };
      return own.length
        ? found("problem", failing(own), about)
        : found("unknown", failingAnyway(failed), about);
    }
    const never = checks.filter((c) => !c.passed);
    return never.length
      ? found(
          "unknown",
          `Did not run to the end: ${namesOf(never)}. Start them on GitHub`,
        )
      : found("ok", `${checks.length} passed`);
  }

  const ready = async (change, tests, reached) => {
    const mergeBy = change.mergeWhenReadyBy;
    const checks = withCheck(change.checks, "tests", tests);
    const done = await work.move(change, "ready", {
      ready_at: nowIso(),
      // Cleared once for good: any red or missing check, conflict, or newer commit ends
      // the upfront yes and leaves the decision to a person as before.
      merge_when_ready_by: null,
      checks_json: JSON.stringify(checks),
      steps_json: JSON.stringify(
        change.steps.map((s) => ({ ...s, state: "done" })),
      ),
    });
    if (
      mergeBy &&
      mergeFor &&
      reached &&
      done.checks.every((c) => c.state === "ok") &&
      (await store.decides(mergeBy, reached.product))
    ) {
      try {
        await mergeFor(mergeBy, done, reached.product, {
          sha: done.sha,
          anyway: false,
        });
        return;
      } catch (err) {
        // When GitHub did not answer at all (502), the merge may still be under way and
        // the next tick checks it; a clean refusal (conflict, newer commit, branch rule)
        // put the change back to `ready` and falls through to tell the person below.
        if (err.statusCode === 502) return;
      }
    }
    const latest = mergeBy ? await store.change(done.id) : done;
    if (latest.status !== "ready") return;
    await tell(
      latest,
      latest.checks.some((c) => c.state === "problem")
        ? `"${inChat(latest.title)}" is finished, but not everything is right. Look at the checks before you merge it.`
        : `"${inChat(latest.title)}" is finished and ready for you.`,
    );
  };

  /** Hands a change on once its tests are done, or after so long that nobody should wait
      for them any more. */
  async function endWaiting(change, reached) {
    const { own, patience, ...now } = await testsOf(change, reached);
    const waited = Date.now() - Date.parse(change.heartbeatAt ?? 0);
    if (patience && waited <= patience) return;
    const tests = testsCheck(
      now.state === "waiting" ? { ...now, state: "unknown" } : now,
    );
    // What a person coded is theirs to put right. HQ's own agent used to start on any
    // red test, which would cost money nobody asked to spend and change the branch under
    // their hands. The same where nobody set up a product manager.
    if (
      !own.length ||
      change.coder ||
      lacksManager(reached.product, change) ||
      change.repairs >= MOST_REPAIRS
    ) {
      await ready(change, tests, reached);
      return;
    }
    const words = await wordsOfTests(reached.client, own);
    await work.repair(change, {
      repairs: change.repairs + 1,
      task: `The change is on GitHub, and these tests fail because of it. Read the code as it is now and put right what is wrong in the change. Never change a test to make it pass. If the tests are right and the plan is wrong, stop and say so.\n${words}`,
      checks_json: JSON.stringify(withCheck(change.checks, "tests", tests)),
    });
  }

  /**
   * Whether it can still be merged as it was checked.
   *
   * Tests that were not right are read again, because they can be started again on GitHub,
   * and HQ tells people to do that. What they said the first time used to stay for good. It
   * only shows here: nobody is told, and no agent starts, when one of them fails now.
   */
  async function readReady(change, reached, pull) {
    if (work.mergeWasLost(change)) {
      await work.notMerged(change);
      return;
    }
    const isSame = pull.head.sha === change.sha;
    const before = (id) => change.checks.find((c) => c.id === id);
    const found = { same: isSame ? null : NOTHING_ADDED };
    // GitHub works out in its own time whether it still fits, and says null until then.
    // Only a clear answer changes anything here.
    if (typeof pull.mergeable === "boolean")
      found.fits = pull.mergeable ? null : fits(change);
    if (isSame && before("tests")?.state !== "ok")
      found.tests = testsCheck(await testsOf(change, reached));
    const news = Object.entries(found).filter(
      ([id, now]) => JSON.stringify(before(id) ?? null) !== JSON.stringify(now),
    );
    if (news.length)
      await work.check(
        change,
        news.reduce(
          (checks, [id, now]) => withCheck(checks, id, now),
          change.checks,
        ),
      );
  }

  /** The checks of a merged change with where its release is, or without that. */
  const withRelease = (change, release) => [
    ...(release ? [release] : []),
    ...change.checks.filter((c) => c.id !== "release"),
  ];

  /** Whether a pull request is over: merged or closed, and the change moved with it. */
  async function endWith(pull, change, { repo }) {
    if (pull.merged_at) {
      const isOwn = ownRelease.commitFor(repo.repo) !== null;
      const live = !isOwn && repo.liveBranch === repo.baseBranch;
      const release = isOwn ? ownRelease.waiting : null;
      await work.move(change, live ? "live" : "merged", {
        merged_at: pull.merged_at,
        sha: pull.merge_commit_sha,
        note: "",
        checks_json: JSON.stringify(withRelease(change, release)),
        ...(live ? { live_at: pull.merged_at } : {}),
      });
      if (live) await onLive(change);
      return true;
    }
    if (pull.state !== "closed") return false;
    await work.move(change, "dropped", { note: "Closed on GitHub" });
    return true;
  }

  /** Whether customers have what was merged. */
  async function readMerged(change, { client, repo }) {
    const own = ownRelease.commitFor(repo.repo);
    const { status } = await client.compare(own ?? repo.liveBranch, change.sha);
    if (["identical", "behind"].includes(status)) {
      await work.move(change, "live", {
        live_at: nowIso(),
        checks_json: JSON.stringify(withRelease(change, null)),
      });
      await onLive(change);
      return;
    }
    if (!own) return;
    const now = await ownRelease.progress(client, repo.liveBranch);
    const before = change.checks.find((c) => c.id === "release");
    if (before?.text === now.text) return;
    const kept = await work.check(change, withRelease(change, now));
    if (kept && now.state === "problem")
      await tell(kept, `"${inChat(change.title)}" is merged. ${now.text}.`);
  }

  async function follow(change) {
    const reached = await reach(change);
    if (!reached) return;
    if (change.status === "merged") {
      await readMerged(change, reached);
      return;
    }
    const pull = await reached.client.pull(change.prNumber);
    if (await endWith(pull, change, reached)) return;
    if (change.status === "ready") await readReady(change, reached, pull);
    if (waitsForTests(change)) await endWaiting(change, reached);
  }

  return {
    async tick(now = Date.now()) {
      const rows = await db.queryAll(
        `SELECT * FROM pm_changes WHERE pr_number IS NOT NULL
         AND status IN (${WATCHED.map(() => "?")})`,
        WATCHED,
      );
      for (const change of rows.map(toChange)) {
        const testing = waitsForTests(change);
        if (change.status === "building" && !testing) continue;
        // After a merge without an answer nobody can do anything with it until HQ knows.
        const isUrgent = testing || work.mergeWasLost(change);
        if (!isUrgent && now - (looked.get(change.id) ?? 0) < SELDOM_MS)
          continue;
        looked.set(change.id, now);
        // One repo that cannot be reached must not keep the others waiting.
        await follow(change).catch((err) =>
          console.error("[products]", err.message),
        );
      }
    },
    /** Looks at one now, however short ago the last time was. When GitHub does not answer,
        the next tick looks again. */
    async look(changeId) {
      looked.delete(changeId);
      const change = await store.change(changeId);
      if (change.prNumber === null || !WATCHED.includes(change.status)) return;
      await follow(change);
      looked.set(changeId, Date.now());
    },
    /** Whether GitHub is through with a change that HQ does not know that of yet. It is
        moved along then, and nothing else is set going, because somebody is about to drop
        it. When GitHub does not answer it counts as not over, so that it can be dropped all
        the same. */
    async isOver(change) {
      try {
        const reached = await reach(change);
        if (!reached) return false;
        const pull = await reached.client.pull(change.prNumber);
        return await endWith(pull, change, reached);
      } catch (err) {
        console.error("[products]", err.message);
        return false;
      }
    },
  };
}
