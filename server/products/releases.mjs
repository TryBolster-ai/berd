import { newId } from "./store.mjs";

const EVERY_MS = 30 * 60_000;
const DAY = 86_400_000;
/** Each one is a question to GitHub. The rest is read next time. */
const MOST_AT_ONCE = 15;

const firstLine = (message) => message.split("\n")[0].trim();
/** As many files as GitHub names of one comparison, and commits of one folder. */
const MOST_FILES = 300;
const MOST_COMMITS = 1_000;

const isMerge = (message) =>
  /^merge (branch|remote|pull request)/i.test(message);

/**
 * Finds out when code of a product reached customers, whoever wrote it. That is each
 * time something was put on the branch customers have, with a change in one of the
 * product's folders. These are the numbered marks on the usage graph.
 *
 * A product without folders has the whole repo, so every release counts for it.
 */
export function createReleases({ db, store, github }) {
  const lastRead = new Map();
  /** Pushes without anything for a product, so that each is compared once. */
  const nothing = new Set();

  async function read(product, repo) {
    const client = await github.open(repo);
    const pushes = (await client.pushes(repo.liveBranch)).filter((p) =>
      ["push", "force_push", "pr_merge", "merge_queue_merge"].includes(
        p.activity_type,
      ),
    );
    const known = new Set(
      (
        await db.queryAll(
          "SELECT sha FROM pm_releases WHERE product_id = ? AND repo = ?",
          [product.id, repo.repo],
        )
      ).map((r) => r.sha),
    );
    const fresh = pushes
      .filter(
        (p) => !known.has(p.after) && !nothing.has(`${product.id}:${p.after}`),
      )
      .slice(0, MOST_AT_ONCE);
    if (!fresh.length) return false;

    // A commit can be weeks older than the day it was released.
    const since = new Date(Date.now() - 200 * DAY).toISOString();
    const inFolders = await Promise.all(
      repo.folders.map((folder) =>
        client.commitsIn(repo.liveBranch, folder, since),
      ),
    );
    const own = new Set(inFolders.flat().map((c) => c.sha));
    const notAllCommits = inFolders.some((c) => c.length >= MOST_COMMITS);
    const isOwn = (path) =>
      !repo.folders.length ||
      repo.folders.some((f) => path === f || path.startsWith(`${f}/`));

    let found = false;
    for (const push of fresh) {
      const { commits, files } = await client.compare(push.before, push.after);
      const titles = commits
        .filter(
          (c) =>
            (!repo.folders.length || own.has(c.sha)) &&
            !isMerge(c.commit.message),
        )
        .map((c) => firstLine(c.commit.message).slice(0, 160))
        .reverse();
      // Files in its folders without a commit HQ could find: it still was a release. Left
      // out, the ones around it would be judged as if nothing else had happened.
      const unnamed =
        !titles.length &&
        notAllCommits &&
        (files.length >= MOST_FILES || files.some((f) => isOwn(f.filename)));
      if (!titles.length && !unnamed) {
        nothing.add(`${product.id}:${push.after}`);
        continue;
      }
      await db.exec(
        `INSERT INTO pm_releases (id, product_id, repo, sha, title, titles_json, at)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (product_id, repo, sha) DO NOTHING`,
        [
          newId("release"),
          product.id,
          repo.repo,
          push.after,
          titles.length > 1
            ? `${titles.length} changes`
            : (titles[0] ?? "A large release"),
          JSON.stringify(titles.slice(0, 60)),
          push.timestamp,
        ],
      );
      found = true;
    }
    return found;
  }

  return {
    async tick(now = Date.now()) {
      for (const product of await store.list()) {
        if (now - (lastRead.get(product.id) ?? 0) < EVERY_MS) continue;
        lastRead.set(product.id, now);
        for (const repo of product.repos)
          if (
            await read(product, repo).catch((err) => {
              console.error("[products]", err.message);
              return false;
            })
          )
            store.announce(product.id);
      }
    },

    async list(productId) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_releases WHERE product_id = ? ORDER BY at DESC",
        [productId],
      );
      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        titles: JSON.parse(r.titles_json),
        repo: r.repo,
        at: r.at,
      }));
    },
  };
}
