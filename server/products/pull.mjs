import { Stopped } from "./errors.mjs";
import { readable } from "./lineDiff.mjs";
import { lookClosely } from "./offLimits.mjs";
import { withTestsWaiting } from "./work.mjs";

/** Nobody on GitHub is called because a text happens to hold their name. */
export const quiet = (text) => text.replace(/@(?=\w)/g, "@\u200b");

/** The lines of changed files, as GitHub gives them, for an agent. */
export const linesOf = (files) =>
  readable(
    files
      .map((f) => `--- ${f.filename}\n${f.patch ?? "(not shown)"}`)
      .join("\n\n"),
  );
export const pullLines = async (client, number) =>
  linesOf(await client.pullFiles(number));

/** What an agent is told that takes a change back by hand. */
export const undoWords = async (client, undone) =>
  `HQ could not simply reverse this, most often because other changes touched the same files since. Take back what these lines did, and keep what came later:\n${await pullLines(client, undone.prNumber)}`;

const STATES = { ok: "OK", problem: "Problem", unknown: "Not checked" };

const bodyOf = ({ change, bug, summary, checks, by }) =>
  [
    summary.seen,
    `## Why\n${change.plan.why}`,
    `## What must stay\n${change.plan.mustStay.map((s) => `- ${s}`).join("\n") || "- Everything else"}`,
    summary.how && `## Try it\n${summary.how}`,
    checks.length &&
      `## Checks\n${checks.map((c) => `- ${STATES[c.state]}: ${c.text}${c.detail ? `. ${c.detail.replaceAll("\n", " ")}` : ""}`).join("\n")}`,
    bug?.source === "github" && `Fixes ${bug.externalId}`,
    `${by}. Only a person can merge it.`,
  ]
    .filter(Boolean)
    .join("\n\n");

/**
 * From a commit that is on GitHub to a pull request that waits for its tests. The same for
 * what HQ's agent built and for what a person coded on their own computer, so that from
 * here on nobody has to know which of the two it was.
 *
 * A pull request can be read by whoever can read the repo, and that can be everybody.
 */
export function createPulls({ store, work, ownRelease }) {
  /** What a pull request says about a change. `summary` is `{ seen, how }`: what people
      see now, and how to try it. `by` is a sentence about who made it, without a name. */
  async function words(change, repo, { summary, checks, by }) {
    const bug = change.bugId
      ? (await store.bugs(change.productId)).find((b) => b.id === change.bugId)
      : null;
    return {
      title: change.title,
      base: repo.baseBranch,
      body: quiet(bodyOf({ change, bug, summary, checks, by })),
    };
  }

  /** GitHub refuses a second one for the same branch. Then the first one is it: it was
      opened a moment ago by a request whose answer got lost. */
  async function open(client, pull) {
    try {
      return await client.openPull(pull);
    } catch (err) {
      const there =
        err.answered === 422 ? await client.openPullOf(pull.head) : null;
      if (!there) throw err;
      return there;
    }
  }

  return {
    words,

    /** What whoever merges a pull request has to know about its `files`, as checks. It goes
        by all that it changes, whoever wrote which part. When HQ's agent went on with what a
        person had sent, only its own checks were left, and nobody was told any more that
        the sign-in was changed too, or something that runs by itself on people's
        computers. */
    toKnow: (repo, files) =>
      [lookClosely(files), ownRelease.installerCheck(repo.repo, files)].filter(
        Boolean,
      ),

    /**
     * Opens the pull request, or takes `known`, the one there is, and leaves the change
     * waiting for GitHub's tests. `files` are the changed files as GitHub compares them,
     * and `more` is kept with the change.
     *
     * Throws `Stopped` when somebody dropped or took over the change meanwhile. A pull
     * request that is nobody's then is closed, or somebody could merge what was dropped.
     */
    async offer(
      change,
      { client, repo, branch, sha, files, known, more, ...about },
    ) {
      const pull =
        known ??
        (await open(client, {
          ...(await words(change, repo, about)),
          head: branch,
        }));
      const kept = await work.sent(change, {
        ...more,
        repo: repo.repo,
        branch,
        sha,
        pr_number: pull.number,
        pr_url: pull.html_url,
        // Whoever goes on after a Stop in this moment does not check it all again. The
        // tests are in it already: a change that is building and waits for none is taken
        // for one that lost its server, and given to HQ's own agent.
        checks_json: JSON.stringify(withTestsWaiting(about.checks)),
        files_json: JSON.stringify(
          files.map((f) => ({
            path: f.filename,
            added: f.additions,
            removed: f.deletions,
          })),
        ),
      });
      if (!kept) {
        const now = await store.change(change.id);
        if (now.prNumber !== pull.number) await client.closePull(pull.number);
        throw new Stopped();
      }
      await work.waitForTests(change, about.checks);
      return pull;
    },
  };
}
