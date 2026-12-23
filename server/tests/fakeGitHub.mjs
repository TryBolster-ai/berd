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

  const putBlob = (text) => {
    const sha = shaOf(["blob", text]);
    blobs.set(sha, text);
    return sha;
  };
  const putTree = (entries) => {
    const sha = shaOf(["tree", [...entries].sort()]);
    trees.set(sha, new Map(entries));
    return sha;
  };
  const putCommit = (tree, parents, message, date = new Date()) => {
    const sha = shaOf(["commit", tree, parents, message, commits.size]);
    commits.set(sha, { tree, parents, message, date: date.toISOString() });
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
        const lines = lineDiff(a.get(filename) ?? "", b.get(filename) ?? "");
        return {
          filename,
          status: !a.has(filename)
            ? "added"
            : b.has(filename)
              ? "modified"
              : "removed",
          additions: lines.filter((l) => l.startsWith("+")).length,
          deletions: lines.filter((l) => l.startsWith("-")).length,
          patch: lines.join("\n"),
        };
      });
  };
  /** Where two lines of history parted. */
  const forkOf = (from, to) =>
    history(to).find((sha) => history(from).includes(sha));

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
      () => ok({ full_name: repo, default_branch: "main", private: true }),
    ],
    [
      "GET",
      /^\/git\/ref\/heads\/(.+)$/,
      ([branch]) =>
        refs.has(branch) ? ok({ object: { sha: refs.get(branch) } }) : none(),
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
      /^\/git\/trees$/,
      (_, { body }) => {
        const tree = new Map(trees.get(body.base_tree));
        for (const { path, content, sha } of body.tree) {
          if (sha === null) tree.delete(path);
          else tree.set(path, putBlob(content));
        }
        return ok({ sha: putTree(tree) }, 201);
      },
    ],
    [
      "POST",
      /^\/git\/commits$/,
      (_, { body }) =>
        ok({ sha: putCommit(body.tree, body.parents, body.message) }, 201),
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
        return ok(pull, 201);
      },
    ],
    ["GET", /^\/pulls\/(\d+)$/, ([number]) => ok(pulls[number - 1])],
    [
      "PATCH",
      /^\/pulls\/(\d+)$/,
      ([number], { body }) => ok(Object.assign(pulls[number - 1], body)),
    ],
    [
      "GET",
      /^\/pulls\/(\d+)\/files$/,
      ([number]) => {
        const { start, head } = pulls[number - 1];
        return ok(
          difference(
            forkOf(refs.get("main"), refs.get(head)) ?? start,
            refs.get(head),
          ),
        );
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
        const { conclusion } = run;
        return ok({
          jobs: [
            {
              id: run.id,
              name: "job",
              conclusion,
              steps: [{ name: "Test", conclusion }],
            },
          ],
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
        const old = new Set(history(from));
        const behind = isAncestor(to, from) ? "behind" : "ahead";
        const fresh = history(to)
          .filter((sha) => !old.has(sha))
          .map((sha) => ({
            sha,
            commit: { message: commits.get(sha).message },
          }));
        const start = (Number(query.get("page") ?? 1) - 1) * 100;
        return ok({
          status: from === to ? "identical" : behind,
          files: difference(forkOf(from, to), to),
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
    refs,
    pulls,
    issues,
    pushes,
    /** What GitHub's storage gives for the address of a log. */
    logAt: (pathname) =>
      new Response(
        `2026-12-23T11:20:46.5370219Z ${logs[pathname.split("/").pop() - 1]}\n2026-12-23T11:20:46.5370219Z ##[error]Process completed with exit code 1.\n`,
      ),
    /** What was asked, as "GET /path". */
    asked: [],
    filesOn: (branch) => filesAt(refs.get(branch)),
    parentsOf: (branch) => commits.get(refs.get(branch)).parents,
    commit(branch, changes, message, date) {
      const parent = refs.get(branch);
      const tree = new Map(trees.get(commits.get(parent).tree));
      for (const [path, text] of Object.entries(changes))
        tree.set(path, putBlob(text));
      const sha = putCommit(putTree(tree), [parent], message, date);
      refs.set(branch, sha);
      return sha;
    },
    /** Says what the tests of the newest commit on a branch did. */
    check(branch, name, conclusion, output = "") {
      const sha = refs.get(branch);
      checks.set(sha, [
        ...(checks.get(sha) ?? []),
        {
          id: logs.push(output),
          name,
          status: conclusion ? "completed" : "in_progress",
          conclusion,
        },
      ]);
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
    merge(number, at = new Date()) {
      const pull = pulls[number - 1];
      const before = refs.get("main");
      const head = refs.get(pull.head);
      const tree = new Map(trees.get(commits.get(before).tree));
      for (const { filename, status } of difference(pull.start, head)) {
        if (status === "removed") tree.delete(filename);
        else
          tree.set(filename, trees.get(commits.get(head).tree).get(filename));
      }
      const sha = putCommit(putTree(tree), [before, head], pull.title, at);
      refs.set("main", sha);
      Object.assign(pull, {
        state: "closed",
        merged_at: at.toISOString(),
        merge_commit_sha: sha,
      });
      pushes.unshift({
        before,
        after: sha,
        ref: "refs/heads/main",
        timestamp: at.toISOString(),
        activity_type: "pr_merge",
      });
      return sha;
    },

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
                    isBinary: false,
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
