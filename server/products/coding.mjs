import { agentName } from "../shared/products/agents.mjs";
import { LONGEST, waitsForTests } from "../shared/products/changes.mjs";
import { branchOf } from "./branch.mjs";
import { writeBrief } from "./brief.mjs";
import { ProductError, Stopped } from "./errors.mjs";
import { merge3Way } from "./merge3Way.mjs";
import { addsKey, holdsKey } from "./offLimits.mjs";
import { undoWords } from "./pull.mjs";
import { mustBeChangeable } from "./repos.mjs";
import { needed, neededLine, nowIso, text } from "./store.mjs";
import { failingByItself, wordsOfTests } from "./testResults.mjs";
import { buildUxAgentPrompt, buildUxReviewPlan } from "./uxReview.mjs";

/** Why it was changed, when nobody wrote a plan. The person's own words say what it does,
    and who they are is nobody's business: anybody may be able to read this on GitHub. */
const OWN_WISH = "Somebody who works with it wanted it, and made it themselves";

/** The plan of a change that a person sends. One they or the product manager wrote before
    stays. What stands in for one follows what they say now. */
const planFor = ({ plan }, { what, tryIt }) =>
  plan && plan.why !== OWN_WISH
    ? plan
    : {
        why: OWN_WISH,
        what,
        mustStay: [],
        workedIf: tryIt || "It does what it says",
      };

/** Converts `client.filesAt()` output (`Map<path, { sha } | string>`, array, or `null`)
    into a `Map<path, sha>` for 3-way merge blob lookups. It used to call `.map()` directly,
    which threw `bf.map is not a function` because `client.filesAt()` returns a `Map` (or
    `null` when a GitHub tree response is truncated). */
function toFileShaMap(files) {
  const result = new Map();
  if (files instanceof Map) {
    for (const [path, entry] of files.entries()) {
      const sha = typeof entry === "string" ? entry : entry?.sha;
      if (sha) result.set(path, sha);
    }
  } else if (Array.isArray(files)) {
    for (const entry of files) {
      if (entry?.path && entry?.sha) result.set(entry.path, entry.sha);
    }
  }
  return result;
}

/** Reads a single file's UTF-8 text at `ref` for 3-way merge. Uses the cached tree map
    when `filesAt()` succeeded, and falls back to per-file `fileAt()` when GitHub truncates
    the recursive tree (`filesAt()` returns `null`). Returns `null` when the file cannot be
    verified so callers report a conflict rather than clobbering upstream edits. */
async function readTextForMerge(client, ref, path, fileMap, treesTruncated) {
  if (!treesTruncated) {
    const blobSha = fileMap.get(path);
    return blobSha ? client.blob(blobSha) : "";
  }
  if (typeof client.fileAt !== "function") return null;
  try {
    const entry = await client.fileAt(ref, path);
    if (!entry || entry.encoding === "base64") return null;
    return String(entry.content ?? "");
  } catch {
    return null;
  }
}

/** Why somebody no longer has a change, in words for the screen it is coded on. `code` is
    for the app there, which offers something else for each. */
function whyNotYours(now, personId) {
  const because = (code, words) => new ProductError(words, 409, code);
  if (now.status === "coding")
    return because(
      "taken_over",
      now.coder.personId === personId
        ? "You went on with this change on another computer"
        : "Somebody else went on with this change",
    );
  if (now.status === "dropped")
    return because(
      "dropped",
      `This change was dropped${now.note ? `. ${now.note}` : ""}`,
    );
  if (["merged", "live"].includes(now.status))
    return because(
      "merged",
      "This change is merged already. Start a new one for what came after",
    );
  if (now.coder && now.status === "stuck")
    return because(
      "stopped",
      `This change was stopped${now.note ? `. ${now.note}` : ""}. Go on with it first`,
    );
  if (now.coder)
    return because(
      "sent",
      "This change was sent already. Go on with it to change more",
    );
  return because("taken_over", "The product manager went on with this change");
}

/**
 * Changes that people make on their own computer, with the agent they like and on their own
 * plan. HQ gives them a branch and a brief, hears now and then that they are still at it,
 * and opens the pull request once they press Send. From there on it goes the way of every
 * other change.
 *
 * HQ never sees how somebody is signed in to their agent, and never runs anything there.
 * What it is told of the work is a short line for the others, and no code, commands or
 * folders.
 *
 * Whoever may decide about a product may do this, and nothing else is asked for: no setup,
 * no limit, no AI account, and not that the product goes on after a pause. All of those
 * limit what HQ does by itself.
 */
export function createCoding({
  store,
  work,
  design,
  github,
  pulls,
  look,
  mergeFor,
  promoteBranch,
}) {
  /** The repo a change is made in. One that was begun stays where its branch is. */
  function repoFor(product, repoId, change = null) {
    const { repos } = product;
    const free = repos.find((r) => r.access === "change");
    if (!free)
      throw new ProductError(
        "None of its repos may be changed. Change that in its settings",
        409,
      );
    const wanted = repoId
      ? repos.find((r) => r.id === repoId)
      : change?.repo
        ? repos.find((r) => r.repo === change.repo)
        : free;
    mustBeChangeable(wanted);
    if (change?.branch && change.repo !== wanted.repo)
      throw new ProductError(`It was begun in ${change.repo}`, 409);
    return wanted;
  }

  const coderFrom = (personId, harness) => ({
    personId,
    harness: neededLine(harness, "The agent", 60),
  });

  /** Asks GitHub before anything is written, so that a connection that does not work is
      found now and leaves nothing behind. */
  async function openRepo(repo) {
    const client = await github.open(repo);
    const [info, base] = await Promise.all([
      client.info(),
      client.head(repo.baseBranch),
    ]);
    if (!base)
      throw new ProductError(
        `${repo.repo} has no branch ${repo.baseBranch}`,
        409,
      );
    return { client, isPublic: !info.private };
  }

  /** What the tests said about what was sent before, or "" when they found nothing. */
  async function whatFailed(client, change, repo) {
    const tests = change.checks.find((c) => c.id === "tests");
    if (tests?.state !== "problem") return "";
    try {
      const all = await client.checks(change.sha);
      const own = await failingByItself(client, all, repo.baseBranch, tests);
      return (await wordsOfTests(client, own)) || tests.detail;
    } catch {
      // The names are enough to begin with. The tests can be run on that computer.
      return tests.detail;
    }
  }

  async function startOf(product, change, repo, known) {
    const { branch } = change;
    const bugs = change.bugId ? await store.bugs(product.id) : [];
    return {
      changeId: change.id,
      claim: change.claim,
      repo: repo.repo,
      baseBranch: repo.baseBranch,
      branch,
      isPushed: known.isPushed,
      brief: writeBrief({
        productId: product.id,
        change,
        bug: bugs.find((b) => b.id === change.bugId),
        keeps: await store.keeps(product.id),
        mockup: await design.drawing(change.mockupId),
        system: await design.system(product.settings.designSystemId),
        branch,
        baseBranch: repo.baseBranch,
        ...known,
      }),
    };
  }

  /** The change an earlier try of the same press of Start made, or null. Only while nothing
      has happened to it since: whoever took it on or is at it has it in their hands, and
      giving it out again would make that two. It used to go by the steps alone. Those begin
      again when somebody takes it over, so the first person got the claim of the second. */
  async function begunBefore(product, personId, attempt) {
    const change =
      attempt && (await store.begunBy(product.id, personId, attempt));
    if (!change) return null;
    if (change.updatedAt !== change.createdAt)
      throw whyNotYours(change, personId);
    return change;
  }

  const wasSent = (change, sha) =>
    Boolean(change.coder) &&
    change.prNumber !== null &&
    change.sha === sha &&
    (waitsForTests(change) || change.status === "ready");
  const sentOf = ({ id, prNumber, prUrl, sha }, withSha = false) => ({
    changeId: id,
    prNumber,
    prUrl,
    ...(withSha && sha ? { sha } : {}),
  });

  /** The pull request there is, also one that an agent opened itself although it was told
      not to. When it is over, the change is too, and there is nothing to add to it. */
  async function pullOf(change, client, personId) {
    if (change.prNumber === null) return client.openPullOf(change.branch);
    const pull = await client.pull(change.prNumber);
    if (pull.state === "open") return pull;
    await look(change.id);
    throw whyNotYours(await store.change(change.id), personId);
  }

  return {
    /**
     * A change without a plan, begun by whoever wants it. That is its approval too.
     *
     * `attempt` is an id that the computer made for this one press of Start. The answer can
     * get lost after the change was made, and then the person presses again. They get the
     * same change then. It used to make a second one with the same title, and the first
     * stood in the list as if they were coding it on another computer. An app that sends
     * none still gets a new change each time.
     */
    async begin(product, personId, { title, harness, repoId, ...sent }) {
      const attempt = text(sent.attempt, 100) || null;
      const coder = coderFrom(personId, harness);
      const repo = repoFor(product, repoId);
      const { isPublic } = await openRepo(repo);
      const begun = () => begunBefore(product, personId, attempt);
      const make = () =>
        work.create(product, {
          status: "coding",
          title,
          origin: "person",
          askedBy: personId,
          approvedBy: personId,
          repo: repo.repo,
          coder,
          attempt,
        });
      const change =
        (await begun()) ??
        (await make().catch(async (err) => {
          // The first one was still under way, and was written in this moment.
          const first = await begun();
          if (!first) throw err;
          return first;
        }));
      return startOf(product, change, repo, { isPushed: false, isPublic });
    },

    /** The same for a change there is: a plan, one that stopped, a finished one, or one
        that somebody else has on their computer. That computer then hears that it lost
        it. What was never sent stays there, and only that person can send it. */
    async take(change, product, personId, { harness, repoId, reopen = false }) {
      work.mayCode(change, { reopen });
      const coder = coderFrom(personId, harness);
      const repo = repoFor(product, repoId, change);
      const { client, isPublic } = await openRepo(repo);
      const reopening =
        reopen && (change.status === "merged" || change.status === "live");
      const baseBranchName = branchOf(product, change);
      const branch = reopening
        ? `${baseBranchName}-${Date.now().toString(36).slice(-4)}`
        : baseBranchName;
      const known = {
        isPublic,
        isPushed: reopening ? false : Boolean(await client.head(branch)),
        failed: reopening ? "" : await whatFailed(client, change, repo),
        undo:
          !reopening && change.kind === "undo" && !change.sha
            ? await undoWords(client, await store.change(change.undoes))
            : "",
      };
      const taken = await work.code(change, coder, {
        repo: repo.repo,
        branch,
        reopen,
      });
      return startOf(product, taken, repo, known);
    },

    /** Resolves either an instant file-level delta from a cached commit on the person's Mac
        or a direct pre-signed `codeload.github.com` download URL so large repositories never
        proxy megabytes through HQ's Fargate server. */
    async archiveSource(change, product, { ref = "base", have = "" } = {}) {
      const repo = repoFor(product, null, change);
      const client = await github.open(repo);
      const baseSha = await client.head(repo.baseBranch);
      if (!baseSha)
        throw new ProductError(
          `${repo.repo} has no branch ${repo.baseBranch}`,
          409,
        );
      const branchSha = change.branch ? await client.head(change.branch) : null;
      const sha = ref === "branch" && branchSha ? branchSha : baseSha;
      const haveSha = /^[0-9a-f]{6,64}$/i.test(String(have || "").trim())
        ? String(have).trim()
        : "";
      if (haveSha && haveSha === sha) {
        return {
          mode: "upToDate",
          sha,
          baseSha,
          branchSha: branchSha ?? "",
        };
      }
      if (haveSha) {
        const delta = await client.deltaBetween(haveSha, sha);
        if (delta.supported) {
          return {
            mode: "delta",
            fromSha: haveSha,
            sha,
            baseSha,
            branchSha: branchSha ?? "",
            files: delta.files,
          };
        }
      }
      return {
        mode: "tarball",
        downloadUrl: await client.archiveUrl(sha),
        sha,
        baseSha,
        branchSha: branchSha ?? "",
      };
    },

    /** Streams a `.tar.gz` snapshot of the base branch (or the change's pushed branch)
        through HQ's company-wide GitHub connection so nobody needs a local Git setup. */
    async archive(change, product, { ref = "base" } = {}) {
      const repo = repoFor(product, null, change);
      const client = await github.open(repo);
      const baseSha = await client.head(repo.baseBranch);
      if (!baseSha)
        throw new ProductError(
          `${repo.repo} has no branch ${repo.baseBranch}`,
          409,
        );
      const branchSha = change.branch ? await client.head(change.branch) : null;
      const sha = ref === "branch" && branchSha ? branchSha : baseSha;
      const stream = await client.tarballStream(sha);
      return {
        stream,
        sha,
        baseSha,
        branchSha: branchSha ?? "",
      };
    },

    /** A sign of life with a few words for the others in HQ. */
    async step(change, personId, { claim, text: words }) {
      const line = neededLine(words, "What it is doing", 120);
      const theirs = { ...change, status: "coding", claim: String(claim) };
      try {
        await work.step(theirs, line, { heartbeat_at: nowIso() });
      } catch (err) {
        if (!(err instanceof Stopped)) throw err;
        throw whyNotYours(await store.change(change.id), personId);
      }
    },

    /**
     * Brings a managed zero-Git workspace up to date with the newest `repo.baseBranch`
     * (3-way merging any local edits onto the latest base tree and pushing the synced
     * commit onto `change.branch` so the client can refresh its base & work folders).
     */
    async sync(
      change,
      product,
      personId,
      { claim, baseSha, parentSha, workspaceFiles = [] } = {},
    ) {
      const isTheirs = change.status === "coding" && change.claim === claim;
      if (!isTheirs) throw whyNotYours(change, personId);
      const repo = repoFor(product, null, change);
      const client = await github.open(repo);
      const latestBase = await client.head(repo.baseBranch);
      if (!latestBase) {
        throw new ProductError(
          `${repo.repo} has no branch ${repo.baseBranch}`,
          409,
        );
      }
      const remoteHead = await client.head(change.branch);
      const treeSourceCommit = parentSha || baseSha || remoteHead || latestBase;
      if (latestBase === baseSha && (!remoteHead || remoteHead === parentSha)) {
        return {
          upToDate: true,
          synced: false,
          baseSha: latestBase,
          branchSha: remoteHead ?? latestBase,
          upstreamFilesChanged: 0,
          conflicts: [],
        };
      }

      const upstreamDelta =
        latestBase !== treeSourceCommit
          ? await client.compare(treeSourceCommit, latestBase).catch(() => null)
          : null;
      const changedOnMain = new Set(
        Array.isArray(upstreamDelta?.files)
          ? upstreamDelta.files.map((f) => String(f.filename || ""))
          : [],
      );
      const { tree: latestTree } = await client.commitInfo(latestBase);
      const treeEntries = [];
      const conflicts = [];
      let baseFileMap = null;
      let latestFileMap = null;
      let treesTruncated = false;

      for (const item of Array.isArray(workspaceFiles) ? workspaceFiles : []) {
        const cleanPath = String(item?.path ?? "")
          .trim()
          .replace(/^\/+/, "");
        if (
          !cleanPath ||
          cleanPath.split("/").includes("..") ||
          cleanPath.startsWith(".git/")
        ) {
          continue;
        }
        const mode = item.executable ? "100755" : "100644";
        if (changedOnMain.has(cleanPath)) {
          if (item.action === "delete" || item.encoding === "base64") {
            conflicts.push(cleanPath);
            continue;
          }
          if (!baseFileMap) {
            const [bf, lf] = await Promise.all([
              client.filesAt(treeSourceCommit),
              client.filesAt(latestBase),
            ]);
            treesTruncated = !bf || !lf;
            baseFileMap = toFileShaMap(bf);
            latestFileMap = toFileShaMap(lf);
          }
          const [baseText, latestText] = await Promise.all([
            readTextForMerge(
              client,
              treeSourceCommit,
              cleanPath,
              baseFileMap,
              treesTruncated,
            ),
            readTextForMerge(
              client,
              latestBase,
              cleanPath,
              latestFileMap,
              treesTruncated,
            ),
          ]);
          if (baseText === null || latestText === null) {
            conflicts.push(cleanPath);
            continue;
          }
          const merged = merge3Way(
            baseText,
            String(item.content ?? ""),
            latestText,
          );
          if (!merged.ok) {
            conflicts.push(cleanPath);
            treeEntries.push({
              path: cleanPath,
              mode,
              text: `<<<<<<< local\n${String(item.content ?? "")}\n=======\n${latestText}\n>>>>>>> ${repo.baseBranch}\n`,
            });
            continue;
          }
          treeEntries.push({
            path: cleanPath,
            mode,
            text: merged.content,
          });
          continue;
        }
        if (item.action === "delete") {
          treeEntries.push({
            path: cleanPath,
            mode: "100644",
            type: "blob",
            sha: null,
          });
        } else if (item.encoding === "base64") {
          const blobSha = await client.createBlob(String(item.content ?? ""));
          treeEntries.push({
            path: cleanPath,
            mode,
            type: "blob",
            sha: blobSha,
          });
        } else {
          treeEntries.push({
            path: cleanPath,
            mode,
            text: String(item.content ?? ""),
          });
        }
      }

      const commitParents =
        remoteHead && remoteHead !== latestBase
          ? [remoteHead, latestBase]
          : [latestBase];
      const author = await store.personOf(personId);
      const branchSha = await client.commit({
        branch: change.branch,
        isNew: !remoteHead,
        parents: commitParents,
        baseTree: latestTree.sha,
        files: treeEntries,
        message: `Sync with ${repo.baseBranch}`,
        author,
      });

      return {
        upToDate: false,
        synced: true,
        baseSha: latestBase,
        branchSha,
        upstreamFilesChanged: changedOnMain.size,
        conflicts,
      };
    },

    /**
     * Turns what that computer pushed into a pull request. `sha` is what was pushed there,
     * so that nothing older is taken for it, and `title` and `what` can be read by anybody
     * who can read the repo.
     *
     * It can be asked twice for the same, because an answer gets lost when HQ is updated
     * in that moment. Then the pull request that is there is the answer.
     */
    async send(
      change,
      product,
      personId,
      { claim, sha: pushedSha, workspaceFiles, baseSha, parentSha, ...typed },
    ) {
      if (pushedSha && wasSent(change, pushedSha)) return sentOf(change);
      // Not while the tests run. A newer version sent in that moment used to be marked with
      // what the tests said about the one before. Going on with it takes it out of the tests.
      const isTheirs = change.status === "coding" && change.claim === claim;
      if (!isTheirs) throw whyNotYours(change, personId);

      const title = neededLine(typed.title, "A title", LONGEST.title);
      const what = needed(typed.what, "What people get", LONGEST.what);
      const tryIt = text(typed.tryIt, LONGEST.tryIt);
      const repo = repoFor(product, null, change);
      const client = await github.open(repo);
      // First of all: once it is merged, its branch can be gone, and nothing is different
      // any more. Neither says what happened.
      const known = await pullOf(change, client, personId);

      let sha = pushedSha;
      if (Array.isArray(workspaceFiles)) {
        if (!workspaceFiles.length)
          throw new ProductError(
            "Nothing is different from what is there already",
            409,
          );
        for (const item of workspaceFiles) {
          const cleanPath = String(item?.path ?? "")
            .trim()
            .replace(/^\/+/, "");
          if (
            !cleanPath ||
            cleanPath.split("/").includes("..") ||
            cleanPath.startsWith(".git/")
          ) {
            throw new ProductError(
              `Invalid file path: ${cleanPath || "(empty)"}`,
            );
          }
          if (
            item.action !== "delete" &&
            item.encoding !== "base64" &&
            typeof item.content === "string" &&
            holdsKey(item.content)
          ) {
            throw new ProductError(
              `There is a key or password in ${cleanPath}. Take it out of the file before sending`,
              409,
            );
          }
        }
        const remoteHead = await client.head(change.branch);
        const latestBase = await client.head(repo.baseBranch);
        const commitParent = remoteHead ?? parentSha ?? baseSha ?? latestBase;
        if (!commitParent) {
          throw new ProductError(
            `${repo.repo} has no branch ${repo.baseBranch}`,
            409,
          );
        }
        // Automatically rebase & 3-way-merge onto the newest `repo.baseBranch` whenever
        // `main` has moved ahead since the workspace started, so Deploy / Push & merge
        // succeeds on the first click without stale-branch conflicts.
        const treeSourceCommit = parentSha ?? baseSha ?? commitParent;
        let baseTreeCommit = treeSourceCommit;
        let commitParents = [commitParent];
        let changedOnMain = new Set();
        let baseFileMap = null;
        let latestFileMap = null;
        let treesTruncated = false;
        if (latestBase && latestBase !== treeSourceCommit) {
          const upstreamDelta = await client
            .compare(treeSourceCommit, latestBase)
            .catch(() => null);
          if (upstreamDelta && Array.isArray(upstreamDelta.files)) {
            changedOnMain = new Set(
              upstreamDelta.files.map((f) => String(f.filename || "")),
            );
            baseTreeCommit = latestBase;
            commitParents =
              remoteHead && remoteHead !== latestBase
                ? [remoteHead, latestBase]
                : [latestBase];
          }
        }
        const { tree: parentTree } = await client.commitInfo(baseTreeCommit);
        const treeEntries = [];
        const conflictingPaths = [];
        for (const item of workspaceFiles) {
          const cleanPath = String(item.path).trim().replace(/^\/+/, "");
          const mode = item.executable ? "100755" : "100644";
          const touchedOnMain =
            baseTreeCommit === latestBase && changedOnMain.has(cleanPath);
          if (touchedOnMain) {
            if (item.action === "delete" || item.encoding === "base64") {
              conflictingPaths.push(cleanPath);
              continue;
            }
            if (!baseFileMap) {
              const [bf, lf] = await Promise.all([
                client.filesAt(treeSourceCommit),
                client.filesAt(latestBase),
              ]);
              treesTruncated = !bf || !lf;
              baseFileMap = toFileShaMap(bf);
              latestFileMap = toFileShaMap(lf);
            }
            const [baseText, latestText] = await Promise.all([
              readTextForMerge(
                client,
                treeSourceCommit,
                cleanPath,
                baseFileMap,
                treesTruncated,
              ),
              readTextForMerge(
                client,
                latestBase,
                cleanPath,
                latestFileMap,
                treesTruncated,
              ),
            ]);
            if (baseText === null || latestText === null) {
              conflictingPaths.push(cleanPath);
              continue;
            }
            const merged = merge3Way(
              baseText,
              String(item.content ?? ""),
              latestText,
            );
            if (!merged.ok) {
              conflictingPaths.push(cleanPath);
              continue;
            }
            treeEntries.push({
              path: cleanPath,
              mode,
              text: merged.content,
            });
            continue;
          }
          if (item.action === "delete") {
            treeEntries.push({
              path: cleanPath,
              mode: "100644",
              type: "blob",
              sha: null,
            });
          } else if (item.encoding === "base64") {
            const blobSha = await client.createBlob(String(item.content ?? ""));
            treeEntries.push({
              path: cleanPath,
              mode,
              type: "blob",
              sha: blobSha,
            });
          } else {
            treeEntries.push({
              path: cleanPath,
              mode,
              text: String(item.content ?? ""),
            });
          }
        }
        if (conflictingPaths.length > 0) {
          throw new ProductError(
            `Merge conflict with latest ${repo.baseBranch} in: ${conflictingPaths.slice(0, 6).join(", ")}. Bring these files up to date with ${repo.baseBranch} and try again.`,
            409,
          );
        }
        const author = await store.personOf(personId);
        const workflowFiles = treeEntries
          .map((f) => f.path)
          .filter((p) => /^\.github\/workflows\//i.test(p));
        try {
          sha = await client.commit({
            branch: change.branch,
            isNew: !remoteHead,
            parents: commitParents,
            baseTree: parentTree.sha,
            files: treeEntries,
            message: `${title}\n\n${what}`,
            author,
          });
        } catch (err) {
          // Fine-grained GitHub PATs without "Workflows: Read and write" permission
          // reject commits touching `.github/workflows/*` with 404/403/422.
          if (
            workflowFiles.length > 0 &&
            (err?.answered === 404 ||
              err?.answered === 403 ||
              err?.answered === 422)
          ) {
            throw new ProductError(
              `GitHub refused changes to ${workflowFiles.join(", ")} because the GitHub connection lacks "Workflows: Read and write" permission. Grant Workflows write access in Apps -> GitHub (or revert workflow edits) and try again.`,
              403,
            );
          }
          throw err;
        }
      } else if ((await client.head(change.branch)) !== sha) {
        throw new ProductError(
          "Not everything has arrived on GitHub yet. Try again",
          409,
        );
      }
      const deployCfg = product.settings?.deploy;
      let targetBranch = repo.baseBranch;
      let deployedTarget =
        targetBranch === repo.liveBranch ? "live" : "staging";
      let deployedUrl;
      if (deployCfg?.autoManage) {
        const choice = typed.deployTarget ?? { kind: "next" };
        if (choice.kind === "live") {
          targetBranch =
            deployCfg.liveBranch || repo.liveBranch || repo.baseBranch;
          deployedTarget = "live";
        } else if (choice.kind === "staging") {
          targetBranch = deployCfg.stagingBranch || "develop";
          deployedTarget = "staging";
        } else if (choice.kind === "release") {
          const found = (deployCfg.releaseTargets ?? []).find(
            (t) =>
              (choice.targetId && t.id === choice.targetId) ||
              (choice.branch && t.branch === choice.branch),
          );
          if (!found)
            throw new ProductError(
              "Selected release target was not found",
              404,
            );
          targetBranch = found.branch;
          deployedTarget = "release";
          deployedUrl = found.endpointUrl;
        } else {
          targetBranch = deployCfg.nextBranch || "next";
          deployedTarget = "next";
        }
        if (
          !deployedUrl &&
          deployedTarget !== "live" &&
          deployCfg.endpointTemplate
        ) {
          deployedUrl = deployCfg.endpointTemplate.replaceAll(
            "{branch}",
            targetBranch,
          );
        }
        const liveSeed =
          (await client.head(deployCfg.liveBranch || repo.liveBranch)) ??
          (await client.head(repo.baseBranch));
        if (liveSeed) await client.ensureBranch(targetBranch, liveSeed);
      }

      const targetRepo = { ...repo, baseBranch: targetBranch };
      const { files } = await client.compare(targetBranch, sha);
      if (!files.length)
        throw new ProductError(
          "Nothing is different from what is there already",
          409,
        );
      const leak = addsKey(files);
      if (leak)
        // It was pushed already, so taking it out of the file is not enough.
        throw new ProductError(
          `There is a key or password in ${leak}, and it is on GitHub now. Replace it with a new one where it comes from, take it out of the file and send it again`,
          409,
        );

      const uxReview = buildUxReviewPlan({
        product,
        diffFiles: files,
        targetBranch,
        previewUrl: deployedUrl || null,
        uxTest: typed.uxTest,
        autoHeal: typed.autoHeal,
      });
      const nextPlan = {
        ...planFor(change, { what, tryIt }),
        deployedBranch: targetBranch,
        deployedTarget,
        ...(deployedUrl ? { deployedUrl } : {}),
        uxReview,
      };
      const next = { ...change, title, plan: nextPlan };
      // Never start a follow-up UX review coding turn when the person asked to merge now
      // (already merged, so re-taking the change fails) or auto-merge once checks pass
      // (re-taking the change pulls it back into coding and clears merge_when_ready_by).
      const uxReviewPrompt =
        uxReview.enabled &&
        uxReview.status === "queued" &&
        !typed.mergeNow &&
        !typed.mergeWhenReady
          ? buildUxAgentPrompt({ product, change: next, review: uxReview })
          : "";
      const about = {
        summary: { seen: what, how: tryIt },
        checks: pulls.toKnow(targetRepo, files),
        by: `Made by a person on their own computer with ${agentName(change.coder.harness)}, in Bolster HQ`,
      };
      // What was typed now counts, also when an earlier one is there.
      if (known)
        await client.changePull(
          known.number,
          await pulls.words(next, targetRepo, about),
        );
      try {
        const pull = await pulls.offer(next, {
          ...about,
          client,
          repo: targetRepo,
          branch: change.branch,
          sha,
          files,
          known,
          more: {
            title,
            plan_json: JSON.stringify(next.plan),
            solution: what.slice(0, 1_000),
            merge_when_ready_by:
              typed.mergeWhenReady && !typed.mergeNow ? personId : null,
            // Only for a server from before people could code here, which reads the same
            // rows while HQ is updated or after going back to it. Its agent, which costs
            // money, starts on red tests unless it did so once already.
            repairs: 1,
          },
        });
        const rolledUpTo = [];
        if (typed.mergeNow && mergeFor) {
          const sentChange = await store.change(change.id);
          await mergeFor(personId, sentChange, product, {
            sha,
            anyway: true,
            targetBranch,
          });
          // Automatic roll-up when auto-managed deployment branches are enabled:
          // Live -> Staging -> Next; Staging -> Next; Next & isolated release-1xxx stay one-way/isolated.
          if (deployCfg?.autoManage && promoteBranch) {
            const liveB = deployCfg.liveBranch || repo.liveBranch;
            const stagingB = deployCfg.stagingBranch || "develop";
            const nextB = deployCfg.nextBranch || "next";
            if (deployedTarget === "live") {
              if (
                stagingB &&
                stagingB !== liveB &&
                (await promoteBranch(repo, personId, {
                  fromBranch: liveB,
                  toBranch: stagingB,
                  message: `Roll up ${liveB} into ${stagingB} after deploying "${title}"`,
                }))
              ) {
                rolledUpTo.push(stagingB);
              }
              const sourceForNext = stagingB || liveB;
              if (
                nextB &&
                nextB !== sourceForNext &&
                (await promoteBranch(repo, personId, {
                  fromBranch: sourceForNext,
                  toBranch: nextB,
                  message: `Roll up ${sourceForNext} into ${nextB} after deploying "${title}"`,
                }))
              ) {
                rolledUpTo.push(nextB);
              }
            } else if (deployedTarget === "staging") {
              if (
                nextB &&
                nextB !== stagingB &&
                (await promoteBranch(repo, personId, {
                  fromBranch: stagingB,
                  toBranch: nextB,
                  message: `Roll up ${stagingB} into ${nextB} after deploying "${title}"`,
                }))
              ) {
                rolledUpTo.push(nextB);
              }
            }
          }
        }
        const hasWorkspaceFiles = Array.isArray(workspaceFiles);
        const includeDeployMeta = Boolean(
          deployCfg?.autoManage || typed.deployTarget,
        );
        const includeUxMeta =
          typed.uxTest !== undefined || typed.autoHeal !== undefined;
        return {
          changeId: change.id,
          prNumber: pull.number,
          prUrl: pull.html_url,
          ...(includeDeployMeta
            ? {
                deployedBranch: targetBranch,
                deployedTarget,
                ...(deployedUrl ? { deployedUrl } : {}),
              }
            : {}),
          ...(includeUxMeta
            ? {
                uxReview,
                ...(uxReviewPrompt ? { uxReviewPrompt } : {}),
              }
            : {}),
          ...(rolledUpTo.length ? { rolledUpTo } : {}),
          ...(hasWorkspaceFiles ? { sha } : {}),
        };
      } catch (err) {
        if (!(err instanceof Stopped)) throw err;
        const now = await store.change(change.id);
        // Sent twice at the same moment, and the other one was first.
        if (wasSent(now, sha))
          return sentOf(now, Array.isArray(workspaceFiles));
        throw whyNotYours(now, personId);
      }
    },
  };
}
