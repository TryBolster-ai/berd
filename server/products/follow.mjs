import { inChat } from "./blocks.mjs";
import { waitsForTests } from "./builder.mjs";
import { nowIso, toChange } from "./store.mjs";

const MINUTE = 60_000;
/** A repo without any tests says nothing at all, so waiting has to end somewhere. */
const NO_TESTS_MS = 10 * MINUTE;
const TOO_LONG_MS = 3 * 60 * MINUTE;
/** What waits for a person changes seldom, and GitHub allows 5,000 questions an hour. */
const SELDOM_MS = 5 * MINUTE;
const MOST_REPAIRS = 1;

const names = (checks) => checks.map((c) => c.name).join(", ");

/**
 * Watches each pull request until customers have it: what the tests say, who merged it,
 * and when the branch customers have holds it.
 */
export function createFollow({ db, store, work, github, tell, onLive }) {
  const looked = new Map();

  const withTests = (change, state, detail) =>
    JSON.stringify([
      { id: "tests", text: "Tests on GitHub", state, detail },
      ...change.checks.filter((c) => c.id !== "tests"),
    ]);

  const ready = async (change, state, detail) => {
    const done = await work.move(change, "ready", {
      ready_at: nowIso(),
      checks_json: withTests(change, state, detail),
      steps_json: JSON.stringify(
        change.steps.map((s) => ({ ...s, state: "done" })),
      ),
    });
    await tell(
      done,
      done.checks.some((c) => c.state === "problem")
        ? `"${inChat(done.title)}" is finished, but not everything is right. Look at the checks before you merge it.`
        : `"${inChat(done.title)}" is finished and ready for you.`,
    );
  };

  async function readTests(change, client, repo) {
    const waited = Date.now() - Date.parse(change.heartbeatAt ?? 0);
    const checks = await client.checks(change.sha);
    if (!checks.length) {
      if (waited > NO_TESTS_MS)
        await ready(change, "unknown", "GitHub ran no tests for this change");
      return;
    }
    const running = checks.filter((c) => !c.done);
    if (running.length) {
      if (waited > TOO_LONG_MS)
        await ready(change, "unknown", `Still running: ${names(running)}`);
      return;
    }
    const failed = checks.filter((c) => c.failed);
    if (!failed.length) {
      const never = checks.filter((c) => !c.passed);
      if (never.length)
        await ready(
          change,
          "unknown",
          `Did not run to the end: ${names(never)}. Start them on GitHub`,
        );
      else await ready(change, "ok", `${checks.length} passed`);
      return;
    }
    // A test that fails without this change as well says nothing about it.
    const base = await client.head(repo.baseBranch);
    const before = new Set(
      (base ? await client.checks(base) : [])
        .filter((c) => c.failed)
        .map((c) => c.name),
    );
    const own = failed.filter((c) => !before.has(c.name));
    if (!own.length) {
      await ready(
        change,
        "unknown",
        `Failing, but also without this change: ${names(failed)}`,
      );
      return;
    }
    if (change.repairs >= MOST_REPAIRS) {
      await ready(change, "problem", `Failing: ${names(own)}`);
      return;
    }
    const words = await Promise.all(
      own.slice(0, 5).map(async (check) => {
        const said = await client.failure(check).catch(() => check.words);
        return `## ${check.name}\n${said.slice(0, 12_000)}`;
      }),
    );
    await work.repair(change, {
      repairs: change.repairs + 1,
      task: `The change is on GitHub, and these tests fail because of it. Read the code as it is now and put right what is wrong in the change. Never change a test to make it pass. If the tests are right and the plan is wrong, stop and say so.\n${words.join("\n\n")}`,
      checks_json: withTests(change, "problem", `Failing: ${names(own)}`),
    });
  }

  async function readPull(change, client, repo) {
    const pull = await client.pull(change.prNumber);
    if (pull.merged_at) {
      const live = repo.liveBranch === repo.baseBranch;
      await work.move(change, live ? "live" : "merged", {
        merged_at: pull.merged_at,
        sha: pull.merge_commit_sha,
        note: "",
        ...(live ? { live_at: pull.merged_at } : {}),
      });
      if (live) await onLive(change);
      return true;
    }
    if (pull.state === "closed") {
      await work.move(change, "dropped", { note: "Closed on GitHub" });
      return true;
    }
    if (change.status !== "ready") return false;
    /* GitHub works out in its own time whether it still fits, and says null until
       then. Only a clear answer changes anything here. */
    const clash = change.checks.some((c) => c.id === "fits");
    if (pull.mergeable === false && !clash)
      await work.set(change.id, {
        checks_json: JSON.stringify([
          ...change.checks,
          {
            id: "fits",
            text: "Fits the newest code",
            state: "problem",
            detail:
              "Somebody else changed the same lines since. Ask for a change to have it brought up to date",
          },
        ]),
      });
    else if (pull.mergeable && clash)
      await work.set(change.id, {
        checks_json: JSON.stringify(
          change.checks.filter((c) => c.id !== "fits"),
        ),
      });
    else return false;
    store.announce(change.productId);
    return true;
  }

  async function follow(change) {
    const product = await store.get(change.productId);
    const repo = product.repos.find((r) => r.repo === change.repo);
    if (!repo) return;
    const client = await github.open(repo);
    if (change.status === "merged") {
      const { status } = await client.compare(repo.liveBranch, change.sha);
      if (["identical", "behind"].includes(status)) {
        await work.move(change, "live", { live_at: nowIso() });
        await onLive(change);
      }
      return;
    }
    if (await readPull(change, client, repo)) return;
    if (waitsForTests(change)) await readTests(change, client, repo);
  }

  return {
    async tick(now = Date.now()) {
      const rows = await db.queryAll(
        `SELECT * FROM pm_changes WHERE pr_number IS NOT NULL
         AND status IN ('building', 'ready', 'stuck', 'merged')`,
      );
      for (const change of rows.map(toChange)) {
        const testing = waitsForTests(change);
        if (change.status === "building" && !testing) continue;
        if (!testing && now - (looked.get(change.id) ?? 0) < SELDOM_MS)
          continue;
        looked.set(change.id, now);
        // One repo that cannot be reached must not keep the others waiting.
        await follow(change).catch((err) =>
          console.error("[products]", err.message),
        );
      }
    },
    /** Looks again at the next tick, however short ago the last time was. */
    soon: (changeId) => looked.delete(changeId),
  };
}
