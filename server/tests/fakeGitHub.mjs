import assert from "node:assert/strict";
import crypto from "node:crypto";
import { lineDiff } from "../products/lineDiff.mjs";

export const LOGS = "https://example.blob.core.windows.net/logs";

const shaOf = (value) =>
  crypto.createHash("sha1").update(JSON.stringify(value)).digest("hex");

/**
 * As much of GitHub as product managers use, in memory: one repo with real commits,
 * branches, pull requests, checks and issues. `handle` answers a request the way
 * GitHub's API does, or with 404.
 */
export function createFakeGitHub(repo, files) {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const refs = new Map();
  const pulls = [];
  const checks = new Map();
  const logs = [];
  const issues = [];
  const pushes = [];

  /** Text, or a Buffer for a picture and the like. */
  const putBlob = (content) => {
    const sha = shaOf(["blob", content]);
    blobs.set(sha, content);
    return sha;
  };
  const putTree = (entries) => {
    const sha = shaOf(["tree", [...entries].sort()]);
    trees.set(sha, new Map(entries));
    return sha;
  };
  const putCommit = (
    tree,
    parents,
    message,
    date = new Date(),
    author = null,
  ) => {
    const sha = shaOf(["commit", tree, parents, message, commits.size]);
    commits.set(sha, {
      tree,
      parents,
      message,
      date: date.toISOString(),
      ...(author ? { author } : {}),
    });
    return sha;
  };
  const filesAt = (sha) =>
    new Map(
      [...trees.get(commits.get(sha).tree)].map(([p, b]) => [p, blobs.get(b)]),
    );
  const isAncestor = (old, sha) =>
    old === sha || commits.get(sha).parents.some((p) => isAncestor(old, p));
  const history = (sha, seen = new Set()) => {
    if (!sha || seen.has(sha)) return [];
    seen.add(sha);
    return [sha, ...commits.get(sha).parents.flatMap((p) => history(p, seen))];
  };
  const difference = (from, to) => {
    const [a, b] = [filesAt(from), filesAt(to)];
    return [...new Set([...a.keys(), ...b.keys()])]
      .filter((p) => a.get(p) !== b.get(p))
      .map((filename) => {
        const [old, now] = [a.get(filename) ?? "", b.get(filename) ?? ""];
        const isText = ![old, now].some(Buffer.isBuffer);
        const lines = isText ? lineDiff(old, now) : [];
        return {
          filename,
          sha: shaOf(["blob", b.get(filename) ?? old]),
          status: !a.has(filename)
            ? "added"
            : b.has(filename)
              ? "modified"
              : "removed",
          additions: lines.filter((l) => l.startsWith("+")).length,
          deletions: lines.filter((l) => l.startsWith("-")).length,
          ...(isText && { patch: lines.join("\n") }),
        };
      });
  };
  /** The same as the API lists it: a file that only moved is one entry without lines. */
  const listed = (from, to) => {
    const all = difference(from, to);
    const cameFrom = (file) =>
      file.status === "added" &&
      all.find((f) => f.status === "removed" && f.sha === file.sha);
    const moved = new Set(all.map(cameFrom).filter(Boolean));
    return all
      .filter((file) => !moved.has(file))
      .map((file) => {
        const old = cameFrom(file);
        if (!old) return file;
        const { filename, sha } = file;
        return {
          filename,
          previous_filename: old.filename,
          sha,
          status: "renamed",
          additions: 0,
          deletions: 0,
        };
      });
  };
  /** Where two lines of history parted. */
  const forkOf = (from, to) =>
    history(to).find((sha) => history(from).includes(sha));
  /** A pull request as the API gives it. In `pulls`, `head` and `base` are the names of
      the branches, which is all that most tests ask for. */
  const pullAnswer = ({ start: _start, headSha, ...pull }) => ({
    ...pull,
    head: { ref: pull.head, sha: refs.get(pull.head) ?? headSha ?? null },
    base: { ref: pull.base },
  });
  /** Puts everything a pull request changes on its base branch, in one commit. */
  const mergeInto = (pull, { parents, message, at }) => {
    const base = pull.base || "main";
    const before = refs.get(base) ?? refs.get("main");
    const head = refs.get(pull.head);
    const tree = new Map(trees.get(commits.get(before).tree));
    for (const { filename, status } of difference(pull.start, head)) {
      if (status === "removed") tree.delete(filename);
      else tree.set(filename, trees.get(commits.get(head).tree).get(filename));
    }
    const sha = putCommit(putTree(tree), parents(before, head), message, at);
    refs.set(base, sha);
    Object.assign(pull, {
      state: "closed",
      headSha: head,
      merged_at: at.toISOString(),
      merge_commit_sha: sha,
    });
    pushes.unshift({
      before,
      after: sha,
      ref: `refs/heads/${base}`,
      timestamp: at.toISOString(),
      activity_type: "pr_merge",
    });
    return sha;
  };

  refs.set(
    "main",
    putCommit(
      putTree(
        Object.entries(files).map(([path, text]) => [path, putBlob(text)]),
      ),
      [],
      "First",
    ),
  );

  const ok = (value, status = 200) => Response.json(value, { status });
  const none = () => Response.json({ message: "Not Found" }, { status: 404 });
  /** What the API answers below /repos/owner/name. */
  const routes = [
    [
      "GET",
      /^$/,
      () =>
        ok({
          full_name: repo,
          default_branch: "main",
          private: world.isPrivate,
          permissions: { push: world.mayPush },
        }),
    ],
    [
      "GET",
      /^\/git\/ref\/heads\/(.+)$/,
      ([branch]) =>
        refs.has(branch) ? ok({ object: { sha: refs.get(branch) } }) : none(),
    ],
    [
      "DELETE",
      /^\/git\/refs\/heads\/(.+)$/,
      ([branch]) => {
        if (!refs.has(branch)) return none();
        refs.delete(branch);
        return new Response(null, { status: 204 });
      },
    ],
    [
      "GET",
      /^\/git\/commits\/(\w+)$/,
      ([sha]) => {
        const { tree, parents } = commits.get(sha);
        return ok({
          sha,
          tree: { sha: tree },
          parents: parents.map((parent) => ({ sha: parent })),
        });
      },
    ],
    [
      "GET",
      /^\/git\/trees\/(\w+)$/,
      ([tree]) =>
        ok({
          truncated: false,
          tree: [...trees.get(tree)].map(([path, sha]) => ({
            path,
            sha,
            type: "blob",
            mode: "100644",
            size: blobs.get(sha).length,
          })),
        }),
    ],
    [
      "GET",
      /^\/git\/blobs\/(\w+)$/,
      ([sha]) =>
        ok({ content: Buffer.from(blobs.get(sha)).toString("base64") }),
    ],
    [
      "POST",
      /^\/git\/blobs$/,
      (_, { body }) => {
        const bytes =
          body.encoding === "base64"
            ? Buffer.from(body.content ?? "", "base64")
            : Buffer.from(String(body.content ?? ""), "utf8");
        return ok({ sha: putBlob(bytes) }, 201);
      },
    ],
    [
      "POST",
      /^\/git\/trees$/,
      (_, { body }) => {
        const tree = new Map(trees.get(body.base_tree));
        for (const { path, content, sha } of body.tree) {
          if (sha === null) tree.delete(path);
          else tree.set(path, sha ?? putBlob(content));
        }
        return ok({ sha: putTree(tree) }, 201);
      },
    ],
    [
      "POST",
      /^\/git\/commits$/,
      (_, { body }) =>
        ok(
          {
            sha: putCommit(
              body.tree,
              body.parents,
              body.message,
              new Date(),
              body.author ?? null,
            ),
          },
          201,
        ),
    ],
    [
      "GET",
      /^\/tarball\/(\w+)$/,
      ([sha]) =>
        commits.has(sha)
          ? new Response(null, {
              status: 302,
              headers: {
                location: `https://codeload.github.com/${repo}/legacy.tar.gz/${sha}`,
              },
            })
          : none(),
    ],
    [
      "POST",
      /^\/git\/refs$/,
      (_, { body }) => {
        refs.set(body.ref.replace("refs/heads/", ""), body.sha);
        return ok({}, 201);
      },
    ],
    [
      "PATCH",
      /^\/git\/refs\/heads\/(.+)$/,
      ([branch], { body }) => {
        if (!isAncestor(refs.get(branch), body.sha))
          return ok({ message: "Update is not a fast forward" }, 422);
        refs.set(branch, body.sha);
        return ok({});
      },
    ],
    [
      "POST",
      /^\/pulls$/,
      (_, { body }) => {
        const isOpen = (p) => p.head === body.head && p.state === "open";
        if (!refs.has(body.head) || pulls.some(isOpen))
          return ok({ message: "Validation Failed" }, 422);
        const number = pulls.length + 1;
        const pull = {
          ...body,
          number,
          start: refs.get(body.base),
          html_url: `https://github.com/${repo}/pull/${number}`,
          state: "open",
          merged_at: null,
          mergeable: true,
        };
        pulls.push(pull);
        return ok(pullAnswer(pull), 201);
      },
    ],
    [
      "GET",
      /^\/pulls$/,
      (_, { query }) => {
        const [owner, branch] = query.get("head").split(":");
        assert.equal(owner, repo.split("/")[0]);
        return ok(
          pulls
            .filter((p) => p.head === branch && p.state === query.get("state"))
            .map(pullAnswer),
        );
      },
    ],
    [
      "GET",
      /^\/pulls\/(\d+)$/,
      ([number]) => ok(pullAnswer(pulls[number - 1])),
    ],
    [
      "POST",
      /^\/merges$/,
      (_, { body }) => {
        const baseSha = refs.get(body.base);
        const headSha = refs.get(body.head);
        if (!baseSha || !headSha) return none();
        if (isAncestor(headSha, baseSha)) {
          return new Response(null, { status: 204 });
        }
        const tree = new Map(trees.get(commits.get(baseSha).tree));
        for (const [path, blobSha] of trees.get(commits.get(headSha).tree)) {
          tree.set(path, blobSha);
        }
        const sha = putCommit(
          putTree(tree),
          [baseSha, headSha],
          body.commit_message || `Merge ${body.head} into ${body.base}`,
        );
        refs.set(body.base, sha);
        return ok({ sha }, 201);
      },
    ],
    [
      "PUT",
      /^\/pulls\/(\d+)\/merge$/,
      ([number], { body }) => {
        const pull = pulls[number - 1];
        if (pull.state !== "open" || pull.draft || !pull.mergeable)
          return ok({ message: "Pull Request is not mergeable" }, 405);
        if (body.sha !== refs.get(pull.head))
          return ok({ message: "Head branch was modified" }, 409);
        assert.equal(body.merge_method, "squash");
        const sha = mergeInto(pull, {
          parents: (before) => [before],
          message: `${body.commit_title}\n\n${body.commit_message}`,
          at: new Date(),
        });
        return ok({ sha, merged: true });
      },
    ],
    [
      "PATCH",
      /^\/pulls\/(\d+)$/,
      ([number], { body }) =>
        ok(pullAnswer(Object.assign(pulls[number - 1], body))),
    ],
    [
      "GET",
      /^\/pulls\/(\d+)\/files$/,
      ([number]) => {
        const { start, head, headSha } = pulls[number - 1];
        const sha = refs.get(head) ?? headSha;
        return ok(listed(forkOf(refs.get("main"), sha) ?? start, sha));
      },
    ],
    // As for a fine-grained token, which HQ asks people for.
    [
      "GET",
      /^\/commits\/\w+\/check-runs$/,
      () => ok({ message: "Resource not accessible" }, 403),
    ],
    [
      "GET",
      /^\/actions\/runs$/,
      (_, { query }) =>
        ok({ workflow_runs: checks.get(query.get("head_sha")) ?? [] }),
    ],
    [
      "GET",
      /^\/actions\/runs\/(\d+)\/jobs$/,
      ([id]) => {
        const run = [...checks.values()]
          .flat()
          .find((r) => r.id === Number(id));
        return ok({
          jobs: run.jobs.map((conclusion) => ({
            id: run.id,
            name: "job",
            conclusion,
            steps: [{ name: "Test", conclusion }],
          })),
        });
      },
    ],
    [
      "GET",
      /^\/actions\/jobs\/(\d+)\/logs$/,
      ([id]) =>
        new Response(null, {
          status: 302,
          headers: { location: `${LOGS}/${id}` },
        }),
    ],
    ["GET", /^\/commits\/\w+\/status$/, () => ok({ statuses: [] })],
    [
      "GET",
      /^\/compare\/(.+)\.\.\.(.+)$/,
      (names, { query }) => {
        const [from, to] = names.map((name) => refs.get(name) ?? name);
        if (!commits.has(from) || !commits.has(to)) return none();
        const old = new Set(history(from));
        const behind = isAncestor(to, from) ? "behind" : "ahead";
        const fresh = history(to)
          .filter((sha) => !old.has(sha))
          .map((sha) => ({
            sha,
            commit: { message: commits.get(sha).message },
          }));
        const start = (Number(query.get("page") ?? 1) - 1) * 100;
        const fork = forkOf(from, to);
        return ok({
          status: from === to ? "identical" : behind,
          merge_base_commit: { sha: fork },
          files: listed(fork, to),
          total_commits: fresh.length,
          commits: fresh.slice(start, start + 100),
        });
      },
    ],
    ["GET", /^\/activity$/, () => ok(pushes)],
    [
      "GET",
      /^\/commits$/,
      (_, { query }) => {
        const folder = query.get("path") ?? "";
        const touches = (sha) => {
          const [parent] = commits.get(sha).parents;
          return (
            parent &&
            difference(parent, sha).some((f) => f.filename.startsWith(folder))
          );
        };
        return ok(
          history(refs.get(query.get("sha")))
            .filter(touches)
            .map((sha) => ({ sha })),
        );
      },
    ],
    ["GET", /^\/issues$/, () => ok(issues)],
  ];

  const world = {
    /** What the token may do, and whether everybody can read the repo. */
    mayPush: true,
    isPrivate: true,
    refs,
    pulls,
    issues,
    pushes,
    /** What GitHub's storage gives for the address of a log. */
    logAt: (pathname) =>
      new Response(
        `2026-12-23T11:20:46.5370219Z ${logs[pathname.split("/").pop() - 1]}\n2026-12-23T11:20:46.5370219Z ##[error]Process completed with exit code 1.\n`,
      ),
    archiveAt: () =>
      new Response(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), {
        status: 200,
        headers: { "content-type": "application/gzip" },
      }),
    /** What was asked, as "GET /path". */
    asked: [],
    filesOn: (branch) => filesAt(refs.get(branch)),
    parentsOf: (branch) => commits.get(refs.get(branch)).parents,
    messageOf: (branch) => commits.get(refs.get(branch)).message,
    authorOf: (branch) => commits.get(refs.get(branch)).author ?? null,
    /** What a push from somebody's computer does: the first one makes the branch. */
    push(branch, changes, message = "Work") {
      if (!refs.has(branch)) refs.set(branch, refs.get("main"));
      return world.commit(branch, changes, message);
    },
    /** GitHub closes the pull request of a branch that is deleted. */
    deleteBranch(branch) {
      refs.delete(branch);
      for (const pull of pulls)
        if (pull.head === branch && pull.state === "open")
          pull.state = "closed";
    },
    commit(branch, changes, message, date) {
      const parent = refs.get(branch);
      const tree = new Map(trees.get(commits.get(parent).tree));
      for (const [path, text] of Object.entries(changes))
        if (text === null) tree.delete(path);
        else tree.set(path, putBlob(text));
      const sha = putCommit(putTree(tree), [parent], message, date);
      refs.set(branch, sha);
      return sha;
    },
    /** Says what the tests of the newest commit on a branch did. GitHub gives the newest
        run first. Said again, it is the same run, which went on or was started again.
        `jobs` is how its parts ended, where that is not how all of it did. */
    check(
      branch,
      name,
      conclusion,
      output = "",
      { jobs = [conclusion], event = "push", endedAt = new Date() } = {},
    ) {
      const sha = refs.get(branch);
      const all = checks.get(sha) ?? [];
      const there = all.findIndex((r) => r.name === name && r.event === event);
      const run = {
        id: logs.push(output),
        name,
        status: conclusion ? "completed" : "in_progress",
        conclusion,
        event,
        updated_at: endedAt.toISOString(),
        jobs,
      };
      checks.set(sha, there < 0 ? [run, ...all] : all.with(there, run));
    },
    /** What a person does on GitHub: "Rebase and merge" puts the commits on main one by
        one, and tells only about the last of them. */
    rebase(number, at = new Date()) {
      const pull = pulls[number - 1];
      const own = history(refs.get(pull.head)).filter(
        (sha) => !history(refs.get("main")).includes(sha),
      );
      for (const sha of own.reverse())
        world.commit(
          "main",
          Object.fromEntries(
            difference(commits.get(sha).parents[0], sha).map(({ filename }) => [
              filename,
              filesAt(sha).get(filename),
            ]),
          ),
          commits.get(sha).message,
          at,
        );
      Object.assign(pull, {
        state: "closed",
        merged_at: at.toISOString(),
        merge_commit_sha: refs.get("main"),
      });
    },
    merge: (number, at = new Date()) =>
      mergeInto(pulls[number - 1], {
        parents: (before, head) => [before, head],
        message: pulls[number - 1].title,
        at,
      }),

    handle(method, pathname, query, body) {
      world.asked.push(`${method} ${pathname}`);
      if (pathname === "/user/repos")
        return ok([{ full_name: repo, default_branch: "main", private: true }]);
      if (pathname === "/graphql")
        return ok({
          data: {
            repository: Object.fromEntries(
              [...body.query.matchAll(/(b\d+): object\(oid: "(\w+)"\)/g)].map(
                ([, key, oid]) => [
                  key,
                  {
                    oid,
                    isBinary: Buffer.isBuffer(blobs.get(oid)),
                    isTruncated: false,
                    text: blobs.get(oid),
                  },
                ],
              ),
            ),
          },
        });
      if (pathname === "/search/issues")
        return ok({ items: issues.filter((i) => i.state === "open") });
      const base = `/repos/${repo}`;
      if (!pathname.startsWith(base)) return none();
      const path = decodeURIComponent(pathname.slice(base.length));
      for (const [verb, pattern, answer] of routes) {
        const match = verb === method && pattern.exec(path);
        if (match) return answer(match.slice(1), { query, body });
      }
      return none();
    },
  };
  return world;
}
