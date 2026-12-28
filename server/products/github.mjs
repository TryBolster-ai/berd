import { ProductError } from "./errors.mjs";

const API = "https://api.github.com";
const REPO = /^[\w.-]+\/[\w.-]+$/;
const PATIENCE_MS = 60_000;
/** Who the vault's log says asked. */
const ACTOR = "product-manager";

/** Where GitHub keeps the output of its tests and its repository archives. */
const LOG_HOSTS =
  /\.(blob\.core\.windows\.net|actions\.githubusercontent\.com)$/;
const ARCHIVE_HOSTS = /(^|\.)codeload\.github\.com$/;
const FAILED = ["failure", "timed_out", "startup_failure"];
/** Ended without looking at anything, which its team decided. */
const LEFT_OUT = ["skipped", "neutral"];
/** How a test ended. Only "success" is a pass: one that was cancelled, or that waits for
    somebody to allow it, has said nothing about the change. */
const endOf = (conclusion) => ({
  passed: conclusion === "success",
  failed: FAILED.includes(conclusion),
  leftOut: LEFT_OUT.includes(conclusion),
});
/** Of what GitHub lists of a branch, not that it was made or deleted. */
const PUTS_THERE = ["push", "force_push", "pr_merge", "merge_queue_merge"];
/** Files in one question. GitHub gives up on questions that take ten seconds. */
const TEXTS_AT_ONCE = 60;

const at = (path) => path.split("/").map(encodeURIComponent).join("/");

/** Rejects when GitHub takes too long. A request nobody answers would otherwise hold
    its product manager for good. */
function inTime(promise) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new ProductError("GitHub took too long to answer", 504)),
      PATIENCE_MS,
    );
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** The lines before each error, which say what went wrong, without their times. */
function aroundErrors(log) {
  const lines = log
    .split("\n")
    .map((line) => line.replace(/^\uFEFF?\d{4}-\S+Z /, ""));
  const errors = lines.flatMap((l, i) =>
    l.startsWith("##[error]") ? [i] : [],
  );
  const near = new Set(
    errors
      .slice(0, 5)
      .flatMap((at) => Array.from({ length: 81 }, (_, i) => at - 80 + i)),
  );
  return lines
    .filter((_, i) => near.has(i))
    .join("\n")
    .slice(-12_000);
}

const pathOf = (repo) => {
  if (!REPO.test(repo))
    throw new ProductError(`"${repo}" is not a repository. Use owner/name`);
  return `/repos/${repo}`;
};

/** Asks GitHub through a connection. `actor` is who the vault's log says it was. */
async function callerOf(connections, connectionId, actor) {
  const connection = await connections.get(connectionId);
  if (connection.connectorId !== "github")
    throw new ProductError("That connection is not for GitHub");
  const request = connections.requester(connection, actor);
  return (method, path, body) =>
    inTime(
      request({
        method,
        url: `${API}${path}`,
        headers: {
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "bolster-hq",
        },
        body,
      }),
    );
}

/**
 * The one function with which HQ merges, and it is made here and nowhere else. HQ used to
 * have none at all, and a person had to go to GitHub for it.
 *
 * It stands apart from `createGitHub` because agents work with what that gives. So they
 * cannot merge, whatever a text they read tells them, and only what is given this function
 * can: merging.mjs, for a person who pressed Merge.
 *
 * `sha` is the commit that person saw. GitHub refuses when the branch has another one by
 * now. The log of the vault names them, because GitHub itself only knows the account that
 * the connection belongs to.
 */
export const createMerger =
  ({ connections }) =>
  async ({ connectionId, repo }, personId, { number, sha, title, message }) => {
    const call = await callerOf(connections, connectionId, personId);
    return call("PUT", `${pathOf(repo)}/pulls/${number}/merge`, {
      merge_method: "squash",
      sha,
      commit_title: title,
      commit_message: message,
    });
  };

/**
 * Human-only branch roll-up promoter (e.g. Live -> Staging -> Next). Stands apart from
 * `createGitHub` for the same reason as `createMerger`: agents can never merge branches.
 */
export const createBranchPromoter =
  ({ connections }) =>
  async (
    { connectionId, repo },
    personId,
    { fromBranch, toBranch, message },
  ) => {
    if (!fromBranch || !toBranch || fromBranch === toBranch) return false;
    const call = await callerOf(connections, connectionId, personId);
    const base = pathOf(repo);
    const missing = (err) => {
      if (err.answered === 404) return null;
      throw err;
    };
    const fromSha = (
      await call("GET", `${base}/git/ref/heads/${at(fromBranch)}`).catch(
        missing,
      )
    )?.object?.sha;
    if (!fromSha) return false;
    const toSha = (
      await call("GET", `${base}/git/ref/heads/${at(toBranch)}`).catch(missing)
    )?.object?.sha;
    if (!toSha) {
      await call("POST", `${base}/git/refs`, {
        ref: `refs/heads/${toBranch}`,
        sha: fromSha,
      });
      return true;
    }
    if (toSha === fromSha) return false;
    try {
      await call("POST", `${base}/merges`, {
        base: toBranch,
        head: fromBranch,
        commit_message:
          message ||
          `Roll up ${fromBranch} into ${toBranch} (Bolster HQ auto-managed deploy)`,
      });
      return true;
    } catch (err) {
      // 204 No Content (already up to date) or 409 conflict: never block the primary deploy.
      if (err.answered === 204 || err.answered === 409) return false;
      throw err;
    }
  };

/**
 * GitHub for product managers, and for what people code themselves, through the
 * connections an admin made in Apps. The token stays in the vault: neither this code nor
 * any model sees it.
 *
 * Nothing here can merge, and that is on purpose. Only a person merges, see
 * `createMerger`.
 */
export function createGitHub({ connections }) {
  const caller = (connectionId) => callerOf(connections, connectionId, ACTOR);

  /** Follows pages until one is not full. */
  async function pages(call, path, most) {
    const all = [];
    for (let page = 1; page <= most; page++) {
      const items = await call(
        "GET",
        `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`,
      );
      all.push(...items);
      if (items.length < 100) break;
    }
    return all;
  }

  return {
    async connected() {
      return (await connections.list())
        .filter((c) => c.connectorId === "github")
        .map(({ id, name }) => ({ id, name }));
    },

    /** Repositories a connection can reach (including private organization repos), the ones
        worked on last first. */
    async repos(connectionId) {
      const call = await caller(connectionId);
      return (
        await pages(
          call,
          "/user/repos?sort=pushed&visibility=all&affiliation=owner,collaborator,organization_member",
          5,
        )
      ).map((r) => ({
        name: r.full_name,
        defaultBranch: r.default_branch,
        private: r.private,
      }));
    },

    async open({ connectionId, repo }) {
      const base = pathOf(repo);
      const call = await caller(connectionId);
      const missing = (err) => {
        if (err.answered === 404) return null;
        throw err;
      };
      /** The workflows GitHub Actions ran for a commit, the newest first. */
      async function runs(sha) {
        const { workflow_runs: all } = await call(
          "GET",
          `${base}/actions/runs?head_sha=${sha}&per_page=100`,
        );
        return all.map((run) => ({
          id: run.id,
          name: run.name,
          event: run.event,
          endedAt: run.updated_at,
          done: run.status === "completed",
          ...endOf(run.conclusion),
        }));
      }

      /** The same as tests. One entry for a run that went well, and one for each part that
          failed, with the name of its `run`: that is all that a run which went well has. */
      async function actions(sha) {
        const all = await Promise.all(
          (await runs(sha)).map(async ({ id, ...run }) => {
            const whole = { ...run, words: "" };
            if (run.leftOut) return [];
            if (!whole.failed) return [whole];
            const { jobs } = await call(
              "GET",
              `${base}/actions/runs/${id}/jobs?per_page=100`,
            );
            const failed = jobs.filter((job) =>
              FAILED.includes(job.conclusion),
            );
            // A workflow with a mistake in it fails before it has any jobs. With jobs of
            // which none failed, GitHub only gave up on one, for example because no Mac
            // was free. That says nothing about the change, and used to count against it.
            if (!failed.length) return [{ ...whole, failed: !jobs.length }];
            return failed.map((job) => ({
              ...whole,
              jobId: job.id,
              name: `${run.name}: ${job.name}`,
              run: run.name,
              words: `Failed at: ${job.steps
                .filter((s) => FAILED.includes(s.conclusion))
                .map((s) => s.name)
                .join(", ")}`,
            }));
          }),
        );
        return all.flat();
      }

      /** The part of a job's output around its errors. GitHub sends whoever asks to
          another company's storage, with an address that opens it without the token. */
      async function jobLog(jobId) {
        const address = await call(
          "GET",
          `${base}/actions/jobs/${jobId}/logs`,
        ).then(
          () => null,
          (err) => err.location,
        );
        const url = URL.canParse(address ?? "") ? new URL(address) : null;
        if (url?.protocol !== "https:" || !LOG_HOSTS.test(url.hostname))
          return "";
        const res = await inTime(fetch(url));
        if (!res.ok) return "";
        return aroundErrors(await inTime(res.text()));
      }

      return {
        repo,
        info: () => call("GET", base),
        runs,

        /** Lists recent GitHub Actions workflow runs (optionally filtered by workflow file or branch). */
        async listWorkflowRuns({ workflow, branch, limit = 10 } = {}) {
          const perPage = Math.max(1, Math.min(30, Number(limit) || 10));
          const params = new URLSearchParams({ per_page: String(perPage) });
          if (branch) params.set("branch", String(branch));
          const path = workflow
            ? `${base}/actions/workflows/${encodeURIComponent(workflow)}/runs?${params}`
            : `${base}/actions/runs?${params}`;
          const res = await call("GET", path);
          return (res?.workflow_runs ?? []).map((r) => ({
            id: r.id,
            name: r.name,
            event: r.event,
            status: r.status,
            conclusion: r.conclusion,
            branch: r.head_branch,
            sha: r.head_sha,
            title: r.display_title,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
            url: r.html_url,
          }));
        },

        /** Lists jobs and failed steps (plus error log excerpts) for a GitHub Actions workflow run. */
        async workflowRunJobs(runId) {
          const res = await call(
            "GET",
            `${base}/actions/runs/${encodeURIComponent(runId)}/jobs?per_page=50`,
          );
          return Promise.all(
            (res?.jobs ?? []).map(async (j) => ({
              id: j.id,
              name: j.name,
              status: j.status,
              conclusion: j.conclusion,
              url: j.html_url,
              failedSteps: (j.steps ?? [])
                .filter((s) => s.conclusion === "failure")
                .map((s) => s.name),
              ...(j.conclusion === "failure"
                ? { logExcerpt: await jobLog(j.id).catch(() => "") }
                : {}),
            })),
          );
        },

        /** Triggers a GitHub Actions workflow_dispatch on `ref` (e.g. `deploy-bolster-hq.yml` on `main`). */
        async dispatchWorkflow(workflow, ref = "main") {
          await call(
            "POST",
            `${base}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`,
            { ref },
          );
          return { dispatched: true, workflow, ref };
        },

        /** The newest commit of a branch, or null when there is no such branch. */
        head: async (branch) =>
          (
            await call("GET", `${base}/git/ref/heads/${at(branch)}`).catch(
              missing,
            )
          )?.object.sha ?? null,
        /** Ensures a branch exists on GitHub, creating it from `fromSha` if missing. */
        async ensureBranch(branch, fromSha) {
          const existing = await this.head(branch);
          if (existing) return existing;
          await call("POST", `${base}/git/refs`, {
            ref: `refs/heads/${branch}`,
            sha: fromSha,
          });
          return fromSha;
        },
        /** Deletes a branch on GitHub. Silently ignores 404/422 if already gone. */
        async deleteBranch(branch) {
          await call("DELETE", `${base}/git/refs/heads/${at(branch)}`).catch(
            (err) => {
              if (err.answered === 404 || err.answered === 422) return;
              throw err;
            },
          );
        },
        commitInfo: (sha) => call("GET", `${base}/git/commits/${sha}`),
        tree: (sha) => call("GET", `${base}/git/trees/${sha}?recursive=1`),
        /** Every file of a commit by its path, with the id of what is in it, or null when
            there are more than GitHub lists. */
        async filesAt(sha) {
          const { tree } = await this.commitInfo(sha);
          const all = await this.tree(tree.sha);
          return all.truncated
            ? null
            : new Map(
                all.tree
                  .filter((e) => e.type !== "tree")
                  .map(({ path, mode, type, sha }) => [
                    path,
                    { mode, type, sha },
                  ]),
              );
        },
        blob: async (sha) =>
          Buffer.from(
            (await call("GET", `${base}/git/blobs/${sha}`)).content,
            "base64",
          ).toString("utf8"),
        blobBase64: async (sha) =>
          String(
            (await call("GET", `${base}/git/blobs/${sha}`)).content ?? "",
          ).replace(/\s+/g, ""),
        createBlob: async (base64Content) =>
          (
            await call("POST", `${base}/git/blobs`, {
              content: base64Content,
              encoding: "base64",
            })
          ).sha,
        /** Short-lived `codeload.github.com` CDN URL for `sha` that opens directly without
            exposing the vault token (same redirect mechanism GitHub uses for Actions job logs). */
        async archiveUrl(sha) {
          const location = await call(
            "GET",
            `${base}/tarball/${encodeURIComponent(sha)}`,
          ).then(
            () => null,
            (err) => err.location,
          );
          const url = URL.canParse(location ?? "") ? new URL(location) : null;
          if (url?.protocol !== "https:" || !ARCHIVE_HOSTS.test(url.hostname)) {
            throw new ProductError(
              `Could not download code archive for ${repo}`,
              502,
            );
          }
          return url.href;
        },
        /** Exact file-level delta from `fromSha` to `toSha` so warm workspaces update in
            under a second instead of re-downloading the whole repository archive. */
        async deltaBetween(fromSha, toSha) {
          if (fromSha === toSha) return { supported: true, files: [] };
          const [fromFiles, toFiles] = await Promise.all([
            this.filesAt(fromSha).catch(() => null),
            this.filesAt(toSha).catch(() => null),
          ]);
          if (!fromFiles || !toFiles) return { supported: false, files: [] };
          const deleted = [];
          const changed = [];
          for (const path of fromFiles.keys()) {
            if (!toFiles.has(path)) deleted.push({ path, action: "delete" });
          }
          for (const [path, entry] of toFiles.entries()) {
            const before = fromFiles.get(path);
            if (
              !before ||
              before.sha !== entry.sha ||
              before.mode !== entry.mode
            ) {
              if (entry.type !== "blob") return { supported: false, files: [] };
              changed.push({
                path,
                sha: entry.sha,
                executable: entry.mode === "100755",
              });
            }
          }
          if (changed.length > 120) return { supported: false, files: [] };
          const queue = [...new Set(changed.map((c) => c.sha))];
          const blobBySha = new Map();
          let totalChars = 0;
          let tooLarge = false;
          const worker = async () => {
            while (queue.length && !tooLarge) {
              const blobSha = queue.shift();
              if (!blobSha) break;
              const b64 = await this.blobBase64(blobSha);
              totalChars += b64.length;
              if (totalChars > 20 * 1024 * 1024) {
                tooLarge = true;
                break;
              }
              blobBySha.set(blobSha, b64);
            }
          };
          await Promise.all([
            worker(),
            worker(),
            worker(),
            worker(),
            worker(),
            worker(),
          ]);
          if (tooLarge) return { supported: false, files: [] };
          return {
            supported: true,
            files: [
              ...deleted,
              ...changed.map((c) => ({
                path: c.path,
                action: "put",
                encoding: "base64",
                content: blobBySha.get(c.sha) ?? "",
                executable: c.executable,
              })),
            ],
          };
        },
        /** Streams a `.tar.gz` archive of `sha` from GitHub without exposing the vault token. */
        async tarballStream(sha) {
          const href = await this.archiveUrl(sha);
          const res = await inTime(fetch(href));
          if (!res.ok || !res.body) {
            throw new ProductError(
              `GitHub archive download answered ${res.status}`,
              502,
            );
          }
          return res.body;
        },
        /** Many files with few requests, by their blob ids. What is not text, or too
            large for GitHub to give whole, is left out. */
        async texts(shas) {
          const [owner, name] = repo.split("/");
          const found = new Map();
          const batches = [];
          for (let i = 0; i < shas.length; i += TEXTS_AT_ONCE)
            batches.push(shas.slice(i, i + TEXTS_AT_ONCE));
          const ask = async (batch) => {
            const objects = batch
              .map(
                (sha, i) =>
                  `b${i}: object(oid: ${JSON.stringify(sha)}) { ... on Blob { oid isBinary isTruncated text } }`,
              )
              .join("\n");
            const { data } = await call("POST", "/graphql", {
              query: `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${objects} } }`,
              variables: { owner, name },
            });
            for (const blob of Object.values(data?.repository ?? {}))
              if (blob?.oid && !blob.isBinary && !blob.isTruncated)
                found.set(blob.oid, blob.text);
          };
          // A few at a time, which is what GitHub asks of everybody.
          const next = async () => {
            for (let b = batches.shift(); b; b = batches.shift()) await ask(b);
          };
          await Promise.all([next(), next(), next(), next()]);
          return found;
        },
        /** GitHub's own search. It knows only the default branch, and nothing about a
            repo that is a fork. */
        search: (words) =>
          call(
            "GET",
            `/search/code?per_page=30&q=${encodeURIComponent(`${words} repo:${repo}`)}`,
          ),

        /** Puts files on a branch in one commit, and returns the commit. `files` are
            `{ path, mode, text }` for what was written. For what the repo holds already
            they are `{ path, mode, type, sha }`, so that it stays the same to the last byte
            and nothing has to be read. sha is null for a file to remove. */
        async commit({
          branch,
          isNew,
          parents,
          baseTree,
          files,
          message,
          author,
        }) {
          const tree = await call("POST", `${base}/git/trees`, {
            base_tree: baseTree,
            tree: files.map(({ text, ...file }) =>
              file.sha === undefined
                ? { ...file, type: "blob", content: text }
                : file,
            ),
          });
          const hasAuthor =
            author?.name?.trim() && author?.email?.trim()
              ? {
                  name: author.name.trim(),
                  email: author.email.trim(),
                }
              : undefined;
          const commit = await call("POST", `${base}/git/commits`, {
            message,
            tree: tree.sha,
            parents,
            ...(hasAuthor ? { author: hasAuthor } : {}),
          });
          if (isNew)
            await call("POST", `${base}/git/refs`, {
              ref: `refs/heads/${branch}`,
              sha: commit.sha,
            });
          // Without force, so that what a person pushed meanwhile is never lost.
          else
            await call("PATCH", `${base}/git/refs/heads/${at(branch)}`, {
              sha: commit.sha,
              force: false,
            });
          return commit.sha;
        },

        openPull: (pull) => call("POST", `${base}/pulls`, pull),
        /** The open pull request of a branch of this repo, or null. */
        openPullOf: async (branch) =>
          (
            await call(
              "GET",
              `${base}/pulls?state=open&head=${encodeURIComponent(`${repo.split("/")[0]}:${branch}`)}`,
            )
          )[0] ?? null,
        /** Writes its title, text and base branch again. */
        changePull: (number, words) =>
          call("PATCH", `${base}/pulls/${number}`, words),
        pull: (number) => call("GET", `${base}/pulls/${number}`),
        pullFiles: (number) => pages(call, `${base}/pulls/${number}/files`, 3),
        closePull: (number) =>
          call("PATCH", `${base}/pulls/${number}`, { state: "closed" }),

        /** Every test GitHub ran for a commit, in each of the ways it reports them. */
        async checks(sha) {
          const [runs, statuses] = await Promise.all([
            call("GET", `${base}/commits/${sha}/check-runs?per_page=100`).catch(
              (err) => {
                // The tokens HQ asks for may not read these, but what GitHub Actions ran.
                if (err.answered === 403 || err.answered === 404) return null;
                throw err;
              },
            ),
            call("GET", `${base}/commits/${sha}/status?per_page=100`),
          ]);
          return [
            ...(runs
              ? runs.check_runs
                  .filter((r) => !LEFT_OUT.includes(r.conclusion))
                  .map((r) => ({
                    checkId: r.id,
                    name: r.name,
                    done: r.status === "completed",
                    ...endOf(r.conclusion),
                    words: [r.output?.title, r.output?.summary, r.output?.text]
                      .filter(Boolean)
                      .join("\n"),
                  }))
              : await actions(sha)),
            ...statuses.statuses.map((s) => ({
              name: s.context,
              done: s.state !== "pending",
              passed: s.state === "success",
              failed: ["failure", "error"].includes(s.state),
              words: s.description ?? "",
            })),
          ];
        },
        /** What a failed test said, as much of it as there is to read. */
        async failure({ words, checkId, jobId }) {
          const more = checkId
            ? (
                await call(
                  "GET",
                  `${base}/check-runs/${checkId}/annotations?per_page=30`,
                )
              ).map((n) => `${n.path}:${n.start_line} ${n.message}`)
            : jobId
              ? [await jobLog(jobId)]
              : [];
          return [words, ...more].filter(Boolean).join("\n");
        },

        /** Recent commits on a branch or ref, newest first. */
        async commits(ref, limit = 20) {
          const perPage = Math.min(Math.max(Number(limit) || 20, 1), 100);
          const rows = await call(
            "GET",
            `${base}/commits?sha=${encodeURIComponent(ref)}&per_page=${perPage}`,
          );
          return (Array.isArray(rows) ? rows : []).map((row) => ({
            sha: row.sha,
            shortSha: String(row.sha ?? "").slice(0, 8),
            message: row.commit?.message ?? "",
            author: row.commit?.author?.name ?? row.author?.login ?? "unknown",
            date: row.commit?.author?.date ?? "",
          }));
        },
        /** Read a single file at any ref, branch, or commit SHA. */
        async fileAt(ref, filePath) {
          const clean = String(filePath ?? "")
            .trim()
            .replace(/^\/+/, "");
          if (!clean || clean.split("/").includes("..")) {
            throw new ProductError(`Invalid file path: ${filePath}`);
          }
          const res = await call(
            "GET",
            `${base}/contents/${at(clean)}?ref=${encodeURIComponent(ref)}`,
          );
          if (!res || res.type !== "file") {
            throw new ProductError(`${clean} is not a file at ${ref}`, 404);
          }
          const raw = String(res.content ?? "").replace(/\s+/g, "");
          const buf = Buffer.from(raw, "base64");
          const isBinary = buf.includes(0);
          return {
            path: res.path ?? clean,
            sha: res.sha ?? "",
            size: res.size ?? buf.length,
            encoding: isBinary ? "base64" : "utf8",
            content: isBinary ? raw : buf.toString("utf8"),
          };
        },
        /** What `to` has that `from` does not: every commit, and up to 300 files. */
        async compare(from, to) {
          const page = (n) =>
            call(
              "GET",
              `${base}/compare/${at(from)}...${at(to)}?per_page=100&page=${n}`,
            );
          const first = await page(1);
          const commits = [...first.commits];
          for (let n = 2; commits.length < first.total_commits; n++) {
            const more = (await page(n)).commits;
            if (!more.length) break;
            commits.push(...more);
          }
          return { ...first, commits };
        },
        /** What was put on a branch and when, newest first. */
        pushes: async (branch) =>
          (
            await call(
              "GET",
              `${base}/activity?per_page=30&time_period=quarter&ref=${encodeURIComponent(`refs/heads/${branch}`)}`,
            )
          ).filter((p) => PUTS_THERE.includes(p.activity_type)),
        /** The commits that changed something in a folder, up to 1,000. */
        commitsIn: (branch, folder, since) =>
          pages(
            call,
            `${base}/commits?sha=${encodeURIComponent(branch)}&since=${since}&path=${encodeURIComponent(folder)}`,
            10,
          ),
        /** Issues and pull requests that changed since, which is all GitHub can list. */
        issuesSince: (since) =>
          pages(
            call,
            `${base}/issues?state=all&sort=updated&direction=desc&since=${encodeURIComponent(since)}`,
            5,
          ),
        /** Every open issue without the pull requests, up to the 1,000 it gives. */
        async openIssues() {
          const all = [];
          for (let page = 1; page <= 10; page++) {
            const { items } = await call(
              "GET",
              `/search/issues?q=${encodeURIComponent(`repo:${repo} is:issue is:open`)}&sort=created&per_page=100&page=${page}`,
            );
            all.push(...items);
            if (items.length < 100) break;
          }
          return all;
        },
      };
    },
  };
}
