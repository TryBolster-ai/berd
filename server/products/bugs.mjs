import { ProductError } from "./errors.mjs";
import { needed, newId, nowIso, text, toBug } from "./store.mjs";
import { isSameBug, planDay, sortBug } from "./sorting.mjs";

const EVERY_MS = 10 * 60_000;

const labelsOf = (issue) =>
  issue.labels.map((l) => (typeof l === "string" ? l : l.name));

/** Teams mark a bug with a label, a type or the title, and seldom all three. */
const isBug = (issue) =>
  !issue.pull_request &&
  (labelsOf(issue).some((l) => /\bbugs?\b/i.test(l)) ||
    /^bug$/i.test(issue.type?.name ?? "") ||
    /^\W*bug\W/i.test(issue.title));

/* "Company: Example Builders" on a line, or the heading "Company" with the name below it,
   as GitHub's forms write it. A sentence that begins with the word is neither. */
const COMPANY_LINE =
  /^[\s>*#_-]*(?:company|customer)s?(?: name)?[\s*_`]*:[\s*_`]*(.{2,80})$/gim;
const COMPANY_HEADING =
  /^#{1,6}\s*(?:company|customer)s?(?: name)?\s*[\r\n]+\s*(.{2,80})$/gim;
const NOBODY = /^(no response|none|n\/?a|unknown|-+)$/i;
const companiesIn = (body) =>
  [
    ...new Set(
      [COMPANY_LINE, COMPANY_HEADING]
        .flatMap((form) => [...String(body ?? "").matchAll(form)])
        .map((m) => m[1].replace(/[*_`]/g, "").trim()),
    ),
  ].filter((name) => name && !name.startsWith("#") && !NOBODY.test(name));

/** What GitHub says about an issue now, in one word to compare with the next time. */
const stateOf = (issue) => `${issue.state} ${issue.closed_at ?? ""}`.trim();

/**
 * Bugs from everywhere, each with the product it belongs to. Before, all of them
 * landed in one shared channel, and nothing said what any of them was about.
 *
 * Words decide the product. When they do not say clearly, a person does, and is
 * offered the best guess.
 */
export function createBugs({ db, store, github }) {
  const lastRead = new Map();

  async function day(productId, stopsWork) {
    const taken = await db.queryAll(
      "SELECT fix_by FROM pm_bugs WHERE product_id = ? AND status = 'open' AND joined_to IS NULL AND stops_work = 0 AND fix_by IS NOT NULL",
      [productId],
    );
    return planDay({
      stopsWork,
      now: new Date(),
      taken: taken.map((r) => r.fix_by),
    });
  }

  const twinOf = async (productId, title) => {
    const rows = await db.queryAll(
      "SELECT id, title FROM pm_bugs WHERE product_id = ? AND status = 'open' AND joined_to IS NULL ORDER BY reported_at ASC",
      [productId],
    );
    return rows.find((r) => isSameBug(r.title, title))?.id ?? null;
  };

  /**
   * Adds a bug, or says that it is known. The place it came from and its number there
   * are kept, so sending it twice adds it once.
   */
  async function add(bug, products) {
    const clear = products.some((p) => p.id === bug.productId);
    const sorted = clear
      ? { productId: bug.productId, guessId: null }
      : sortBug(bug, products);
    const twin = sorted.productId
      ? await twinOf(sorted.productId, bug.title)
      : null;
    const open = bug.status === undefined || bug.status === "open";
    const row = await db.queryOne(
      `INSERT INTO pm_bugs
       (id, product_id, guess_id, source, external_id, from_customer, url, title, body,
        page, companies_json, stops_work, next_only, status, source_state, joined_to, sorted_by,
        first, fix_by, reported_by, reported_at, fixed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
       ON CONFLICT (source, external_id) DO NOTHING RETURNING id`,
      [
        newId("bug"),
        sorted.productId,
        sorted.guessId,
        bug.source,
        bug.externalId,
        bug.fromCustomer ? 1 : 0,
        bug.url ?? "",
        needed(bug.title, "A title", 200),
        text(bug.body, 8_000),
        text(bug.page, 300),
        JSON.stringify(bug.companies ?? []),
        bug.stopsWork ? 1 : 0,
        bug.nextOnly ? 1 : 0,
        bug.status ?? "open",
        bug.sourceState ?? "",
        open ? twin : null,
        clear ? "a person" : "its words",
        sorted.productId && open && !twin
          ? await day(sorted.productId, bug.stopsWork)
          : null,
        text(bug.reportedBy, 80),
        bug.reportedAt ?? nowIso(),
        bug.fixedAt ?? null,
        nowIso(),
      ],
    );
    if (row) store.announce(sorted.productId ?? "");
    return row?.id ?? null;
  }

  async function get(id) {
    const row = await db.queryOne("SELECT * FROM pm_bugs WHERE id = ?", [
      String(id ?? ""),
    ]);
    if (!row) throw new ProductError("That bug no longer exists", 404);
    return toBug(row);
  }

  async function readRepo({ connectionId, repo }, products) {
    const key = `issues:${repo}`;
    const since = await store.readState(key);
    const client = await github.open({ connectionId, repo });
    const started = nowIso();
    // The first time only what is open now. After that, whatever changed.
    const issues = since
      ? await client.issuesSince(since)
      : await client.openIssues();
    const own = products.filter((p) => p.repos.some((r) => r.repo === repo));
    for (const issue of issues) {
      const externalId = `${repo}#${issue.number}`;
      const status =
        issue.state === "open"
          ? "open"
          : issue.state_reason === "completed" || !issue.state_reason
            ? "fixed"
            : "not_a_bug";
      const known = await db.queryOne(
        "SELECT * FROM pm_bugs WHERE source = 'github' AND external_id = ?",
        [externalId],
      );
      if (known) {
        if (known.source_state !== stateOf(issue))
          await followIssue(toBug(known), issue, status);
        continue;
      }
      if (!isBug(issue)) continue;
      const labels = labelsOf(issue);
      await add(
        {
          source: "github",
          externalId,
          // GitHub says who opened an issue and not whose words are in it. Forms and
          // HQ's own workflows open them for customers.
          fromCustomer: true,
          url: issue.html_url,
          title: issue.title.replace(/^\W*bug\W+/i, "").trim() || issue.title,
          body: issue.body ?? "",
          labels,
          companies: companiesIn(issue.body),
          stopsWork: labels.some((l) =>
            /urgent|critical|blocker|\bp[01]\b|stops? work/i.test(l),
          ),
          nextOnly: labels.some((l) => /\bnext\b/i.test(l)),
          status,
          sourceState: stateOf(issue),
          reportedBy: issue.user?.login ?? "",
          reportedAt: issue.created_at,
          fixedAt: status === "open" ? null : issue.closed_at,
        },
        own,
      );
    }
    await store.writeState(key, started);
  }

  /** Called when an issue was closed or opened again since HQ last looked, and only
      then. A comment on it does not undo what a person decided in HQ meanwhile. */
  async function followIssue(bug, issue, status) {
    const open = status === "open";
    const again = open && bug.status !== "open";
    const fixBy =
      again && bug.productId
        ? await day(bug.productId, bug.stopsWork)
        : bug.fixBy;
    await db.transaction(async (tx) => {
      await tx.exec("UPDATE pm_bugs SET source_state = ? WHERE id = ?", [
        stateOf(issue),
        bug.id,
      ]);
      if (open === (bug.status === "open")) return;
      await tx.exec(
        "UPDATE pm_bugs SET status = ?, fixed_at = ?, fix_by = ? WHERE id = ?",
        [status, open ? null : issue.closed_at, fixBy, bug.id],
      );
      if (!open) await leaveCopies(tx, bug, status, issue.closed_at);
    });
    store.announce(bug.productId ?? "");
  }

  /** When an issue is closed, a copy of it can still be open: teams close the older of
      two and go on in the other. That one takes its place. Without one, the reports
      that are not on GitHub are done with it. */
  async function leaveCopies(tx, bug, status, closedAt) {
    const next = await tx.queryOne(
      `SELECT id FROM pm_bugs WHERE joined_to = ? AND source = 'github' AND status = 'open'
       ORDER BY reported_at ASC, id ASC LIMIT 1`,
      [bug.id],
    );
    if (!next) {
      await tx.exec(
        "UPDATE pm_bugs SET status = ?, fixed_at = ? WHERE joined_to = ? AND status = 'open'",
        [status, closedAt, bug.id],
      );
      return;
    }
    await tx.exec(
      "UPDATE pm_bugs SET joined_to = NULL, fix_by = ? WHERE id = ?",
      [bug.fixBy, next.id],
    );
    await tx.exec("UPDATE pm_bugs SET joined_to = ? WHERE joined_to = ?", [
      next.id,
      bug.id,
    ]);
  }

  return {
    get,
    add: async (bug) => add(bug, await store.list()),

    async tick(now = Date.now()) {
      const products = await store.list();
      const repos = new Map(
        products.flatMap((p) => p.repos).map((r) => [r.repo, r]),
      );
      for (const repo of repos.values()) {
        if (now - (lastRead.get(repo.repo) ?? 0) < EVERY_MS) continue;
        lastRead.set(repo.repo, now);
        await readRepo(repo, products).catch((err) =>
          console.error("[products]", err.message),
        );
      }
    },

    async reports(id) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_bugs WHERE joined_to = ? ORDER BY reported_at ASC",
        [id],
      );
      return rows.map(toBug);
    },

    async update(id, patch) {
      const bug = await get(id);
      const values = {};
      if (patch.productId !== undefined && patch.productId !== bug.productId) {
        const product = await store.get(patch.productId);
        Object.assign(values, {
          product_id: product.id,
          guess_id: null,
          sorted_by: "a person",
          joined_to: null,
          fix_by: await day(product.id, bug.stopsWork),
        });
      }
      if (patch.status !== undefined) {
        if (!["open", "fixed", "not_a_bug"].includes(patch.status))
          throw new ProductError("A bug is open, fixed or not a bug");
        values.status = patch.status;
        values.fixed_at = patch.status === "open" ? null : nowIso();
        // One that is opened again would be late at once with the day it had.
        if (patch.status === "open" && bug.status !== "open" && bug.productId)
          values.fix_by ??= await day(bug.productId, bug.stopsWork);
      }
      if (patch.first !== undefined) values.first = patch.first ? 1 : 0;
      if (patch.stopsWork !== undefined) {
        values.stops_work = patch.stopsWork ? 1 : 0;
        if (bug.productId)
          values.fix_by ??= await day(bug.productId, patch.stopsWork);
      }
      const names = Object.keys(values);
      if (!names.length) return;
      const sets = names.map((n) => `${n} = ?`).join(", ");
      await db.exec(`UPDATE pm_bugs SET ${sets} WHERE id = ?`, [
        ...Object.values(values),
        id,
      ]);
      // Its copies go where it goes and are done when it is.
      if (values.product_id || values.status)
        await db.exec(
          "UPDATE pm_bugs SET product_id = ?, status = ?, fixed_at = ? WHERE joined_to = ?",
          [
            values.product_id ?? bug.productId,
            values.status ?? bug.status,
            values.status ? values.fixed_at : bug.fixedAt,
            id,
          ],
        );
      store.announce(bug.productId ?? "");
      if (values.product_id) store.announce(values.product_id);
    },

    /** Tries again to sort what nobody sorted, after a product got other words or repos. */
    async sortAgain() {
      const products = await store.list();
      const rows = await db.queryAll(
        "SELECT * FROM pm_bugs WHERE product_id IS NULL AND status = 'open'",
      );
      for (const bug of rows.map(toBug)) {
        const [repo] = bug.externalId.split("#");
        const own =
          bug.source === "github"
            ? products.filter((p) => p.repos.some((r) => r.repo === repo))
            : products;
        const { productId, guessId } = sortBug(bug, own);
        if (guessId === bug.guessId && !productId) continue;
        await db.exec(
          "UPDATE pm_bugs SET product_id = ?, guess_id = ?, joined_to = ?, fix_by = ? WHERE id = ?",
          [
            productId,
            productId ? null : guessId,
            productId ? await twinOf(productId, bug.title) : null,
            productId ? await day(productId, bug.stopsWork) : null,
            bug.id,
          ],
        );
      }
      store.announce();
    },

    async separate(id) {
      const bug = await get(id);
      if (!bug.joinedTo)
        throw new ProductError("It is a bug of its own already");
      await db.exec(
        "UPDATE pm_bugs SET joined_to = NULL, fix_by = ? WHERE id = ?",
        [bug.productId ? await day(bug.productId, bug.stopsWork) : null, id],
      );
      store.announce(bug.productId ?? "");
    },
  };
}
