import { ProductError } from "./errors.mjs";
import { quiet } from "./pull.mjs";
import { mustBeChangeable } from "./repos.mjs";

/** Why a pull request cannot be merged as it is, or "" when nothing speaks against it. Read
    from what GitHub knows, because its own answer to a merge is one sentence for several
    reasons. */
function whyNot(pull, change, expectedBase) {
  if (pull.merged_at) return "It is merged already";
  if (pull.state !== "open") return "Its pull request was closed on GitHub";
  // Checked against one branch, it says nothing about another one.
  if (pull.base.ref !== expectedBase)
    return `On GitHub it goes into ${pull.base.ref} and not into ${expectedBase}. Change that there first`;
  if (pull.head.sha !== change.sha)
    return "Something was added to it on GitHub after it was checked. Go on with it on your computer and send it, so that all of it is checked";
  if (pull.draft)
    return "It is still a draft on GitHub. Open it there and press Ready for review";
  if (pull.mergeable === false)
    return "It no longer fits the newest code, because somebody else changed the same lines. It has to be brought up to date first";
  return "";
}

/** What people get, in the words of its pull request. Only what stands there: a plan or an
    idea can hold a customer's words, and the commit is as public as the repo. Never empty,
    or GitHub would write in who made which commit. */
const messageOf = (pull) =>
  [
    (pull.body ?? "").split(/(^|\n)## /)[0].trim(),
    "Merged by a person in Bolster HQ.",
  ]
    .filter(Boolean)
    .join("\n\n");

/** Whether the source branch should be auto-deleted after merging into `targetBranch`.
    Merging into Live (main/master) or Staging (develop) cleans up the merged branch.
    Merging into Next (next/nextnext) keeps the branch alive because Next is a one-way
    testing road and the branch still merges into develop/main later. */
export function shouldAutoDeleteBranch(
  sourceBranch,
  targetBranch,
  product,
  repo,
) {
  if (!sourceBranch || !targetBranch || sourceBranch === targetBranch) {
    return false;
  }
  const deploy = product?.settings?.deploy;
  const liveBranch = deploy?.liveBranch || repo?.liveBranch || "main";
  const stagingBranch = deploy?.stagingBranch || "develop";
  const nextBranch = deploy?.nextBranch || "next";
  const protectedBranches = new Set(
    [
      "main",
      "master",
      "develop",
      "staging",
      "next",
      "nextnext",
      repo?.baseBranch,
      repo?.liveBranch,
      liveBranch,
      stagingBranch,
      nextBranch,
    ]
      .filter(Boolean)
      .map((b) => b.toLowerCase()),
  );
  if (protectedBranches.has(sourceBranch.toLowerCase())) return false;

  const targetLower = targetBranch.toLowerCase();
  if (
    targetLower === nextBranch.toLowerCase() ||
    targetLower === "next" ||
    targetLower === "nextnext"
  ) {
    return false;
  }
  return (
    targetLower === liveBranch.toLowerCase() ||
    targetLower === stagingBranch.toLowerCase() ||
    targetLower === "main" ||
    targetLower === "master" ||
    targetLower === "develop"
  );
}

/** GitHub computes PR mergeability asynchronously right after opening or pushing to a PR.
    While it is still computing, `PUT /pulls/:number/merge` often answers 405/409 even though
    the PR has no conflicts. */
const DEFAULT_MERGE_RETRY_DELAYS_MS = [800, 1_500, 2_500, 3_500];

const isComputingMergeable = (pull) =>
  Boolean(
    pull &&
      pull.state === "open" &&
      (pull.mergeable === null || pull.mergeable_state === "unknown"),
  );

/**
 * Merging, for a person who pressed Merge — either after the checks finished, or upfront
 * when sending that exact version ("Send, and merge once the checks pass"). `merge` is the
 * only function in HQ that can, and only this has it, see `createMerger` in github.mjs.
 *
 * It used to be possible on GitHub alone, and later only after the checks had finished.
 * GitHub is still there, and it is the one left when the connection may not merge.
 */
export function createMerging({
  work,
  github,
  merge,
  look,
  retryDelays = DEFAULT_MERGE_RETRY_DELAYS_MS,
}) {
  return async function mergeFor(
    personId,
    change,
    product,
    { sha, anyway, targetBranch },
  ) {
    work.mayMerge(change, { sha, anyway });
    const repo = product.repos.find((r) => r.repo === change.repo);
    if (!repo)
      throw new ProductError(
        `${change.repo} is no longer tied to this product`,
        409,
      );
    mustBeChangeable(repo);
    const expectedBase =
      targetBranch || change.plan?.deployedBranch || repo.baseBranch;
    const client = await github.open(repo);
    const pull = await client.pull(change.prNumber);
    const before = whyNot(pull, change, expectedBase);
    if (before) {
      await look(change.id);
      throw new ProductError(before, 409);
    }

    const taken = await work.merging(change, personId);
    let lastErr = null;
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        await merge(repo, personId, {
          number: change.prNumber,
          sha: change.sha,
          title: quiet(`${change.title} (#${change.prNumber})`),
          message: quiet(messageOf(pull)),
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const mayBeTransient = err.answered === 405 || err.answered === 409;
        if (!mayBeTransient || attempt === retryDelays.length) break;
        const latest = await client.pull(taken.prNumber).catch(() => null);
        if (latest?.merged_at) {
          lastErr = null;
          break;
        }
        if (!isComputingMergeable(latest)) break;
        const delay = retryDelays[attempt];
        if (delay > 0) {
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }
    if (lastErr) {
      await afterRefusal(lastErr, taken, { client, expectedBase });
    }
    // It is merged, whatever happens now. If this look fails, the next round finds it.
    await look(change.id).catch((err) =>
      console.error("[products]", err.message),
    );
    if (shouldAutoDeleteBranch(change.branch, expectedBase, product, repo)) {
      await client
        .deleteBranch(change.branch)
        .catch((err) => console.error("[products]", err.message));
    }
  };

  /** Returns when it was merged all the same. */
  async function afterRefusal(err, taken, { client, expectedBase }) {
    const now = await client.pull(taken.prNumber).catch(() => null);
    const saidNo = err.answered >= 400 && err.answered < 500;
    if (!saidNo) {
      // Its answer got lost, and nobody else can have been faster in that moment.
      if (now?.merged_at) return;
      // It may still be doing it, so it stays taken. HQ looks again and lets go of it.
      throw new ProductError(
        "GitHub did not say whether it merged it. HQ looks again in a few minutes",
        502,
      );
    }
    await work.notMerged(taken);
    const why = now && whyNot(now, taken, expectedBase);
    if (why) await look(taken.id);
    throw new ProductError(
      why ||
        `GitHub would not merge it. ${err.message}. You can try it on GitHub`,
      409,
    );
  }
}
