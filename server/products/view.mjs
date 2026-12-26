import { CODED_BY_PEOPLE, waitsForTests } from "../shared/products/changes.mjs";
import { judge } from "./impact.mjs";
import { toBug, toChange, toUsage } from "./store.mjs";
import { byUrgency } from "./sorting.mjs";

const WEEKS_SHOWN = 26;
const MOST_MESSAGES = 200;
const MOST_CLOSED_BUGS = 100;

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Where counting the north star is. With another star it has to be done again. */
function countState(product, change) {
  const star = product.spec.northStar?.name;
  if (star && product.setup.counted?.at(-1)?.name === star) return "done";
  if (!change) return "todo";
  return (
    {
      ready: "ready",
      stuck: "stuck",
      merged: "done",
      live: "done",
    }[change.status] ?? "building"
  );
}

/** How far the setup is. What is left has to be done before it can be turned on. */
export function setupState(product, { keeps, countChange }) {
  const { baseline = "todo" } = product.setup;
  const state = {
    repos: product.repos.length > 0,
    northStar: Boolean(product.spec.northStar),
    count: countState(product, countChange),
    countChangeId: countChange?.id ?? null,
    baseline:
      baseline === "read" && !keeps.unread && keeps.confirmed
        ? "done"
        : baseline,
  };
  return {
    ...state,
    left: [
      !state.repos && "Tie it to a repo",
      !state.northStar && "Pick its north star",
      state.count !== "done" && "Merge the change that starts counting",
      ["todo", "working"].includes(state.baseline) &&
        "Write down what exists today",
      state.baseline === "read" &&
        (keeps.unread
          ? `Confirm ${count(keeps.unread, "must-keep")}`
          : "Confirm at least one must-keep"),
    ].filter(Boolean),
  };
}

function detailOf(change) {
  if (change.status === "plan") return "A plan to read";
  if (change.status === "stuck") return change.note || "It stopped";
  const wrong = change.checks.filter((c) => c.state === "problem").length;
  return wrong
    ? `Finished, with ${count(wrong, "problem")}`
    : "Finished. Look at it, then merge it";
}

/** What waits for a person, the most pressing first. Without a product manager that is
    only what people coded or took back themselves: somebody has to merge that all the
    same. */
function waiting(product, { changes, keeps, setup }) {
  const order = ["ready", "stuck", "plan"];
  const items = changes
    .filter((c) => order.includes(c.status))
    .filter((c) => product.stage !== "off" || c.approvedBy)
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
    .map((c) => ({
      productId: product.id,
      changeId: c.id,
      title: c.title,
      detail: detailOf(c),
      stuck: c.status === "stuck",
      action: c.status === "ready" ? "Review" : "Look",
    }));
  if (product.stage === "off") return items;
  if (product.stage === "setup")
    items.push({
      productId: product.id,
      changeId: null,
      title: `Finish setting up ${product.name}`,
      detail: setup.left[0] ?? "Everything is ready. Turn it on",
      action: "Continue",
    });
  else if (keeps.unread)
    items.push({
      productId: product.id,
      changeId: null,
      title: `Read ${count(keeps.unread, "must-keep")} of ${product.name}`,
      detail: "It suggested them. Confirm each one or take it away",
      action: "Confirm",
    });
  return items;
}

/** A change as people get it, without notes to the agent, without what HQ remembers of
    each failed test, and without the claim: whoever has that is taken for the one who has
    the change. */
const shownChange = ({
  task: _t,
  claim: _c,
  repairs: _r,
  restarts: _s,
  heartbeatAt,
  ...change
}) => ({
  ...change,
  checks: change.checks.map(({ failed: _f, ...check }) => check),
  // An app from before people could code here does not know `coding`, and its whole window
  // went down over it. To that one it is being built, with its steps and a Stop that works.
  // `seenAt` tells newer ones what it is, see `filled` in useProducts.ts.
  status: change.status === "coding" ? "building" : change.status,
  // Only a computer somebody codes on can be gone for days without anything being wrong.
  seenAt: change.status === "coding" ? heartbeatAt : null,
  // It is written when somebody presses Merge, and GitHub may still say no.
  mergedBy: change.mergedAt ? change.mergedBy : null,
  mergeWhenReadyBy: waitsForTests(change) ? change.mergeWhenReadyBy : null,
});

const groupBy = (rows, key) => Map.groupBy(rows, (row) => row[key]);

/** Everything HQ shows about products, put together for whoever asks. */
export function createView({
  db,
  store,
  spec,
  design,
  work,
  releases,
  asker,
  github,
  ownRelease,
  aiConnected,
  busyWith,
}) {
  /** Products as everybody sees them. One question to the database for each kind of
      thing and not for each product, because every open HQ asks this all day. */
  async function products(userId) {
    const all = await store.list();
    const since = new Date(Date.now() - WEEKS_SHOWN * 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const [keepRows, changeRows, bugRows, usageRows, routineRows, isAdmin] =
      await Promise.all([
        db.queryAll(
          "SELECT product_id, confirmed_at FROM pm_keeps WHERE dropped_at IS NULL",
        ),
        db.queryAll(
          `SELECT * FROM pm_changes
           WHERE status IN ('ready', 'stuck', 'plan', 'coding', 'building')
           OR (kind = 'count' AND status <> 'dropped') ORDER BY created_at DESC`,
        ),
        db.queryAll(
          "SELECT product_id FROM pm_bugs WHERE status = 'open' AND joined_to IS NULL AND product_id IS NOT NULL",
        ),
        db.queryAll(
          "SELECT * FROM pm_usage WHERE week >= ? ORDER BY week ASC",
          [since],
        ),
        db.queryAll(
          "SELECT product_id, next_at FROM pm_routines WHERE kind = 'check' AND enabled = 1",
        ),
        store.isAdmin(userId),
      ]);
    const byProduct = [keepRows, changeRows, bugRows, usageRows].map((rows) =>
      groupBy(rows, "product_id"),
    );
    return all.map((product) => {
      const [keepsOf, changesOf, bugsOf, usageOf] = byProduct.map(
        (m) => m.get(product.id) ?? [],
      );
      const confirmed = keepsOf.filter((k) => k.confirmed_at).length;
      const keeps = { confirmed, unread: keepsOf.length - confirmed };
      const changes = changesOf.map(toChange);
      const setup = setupState(product, {
        keeps,
        countChange: changes.find(
          (c) =>
            c.kind === "count" &&
            c.plan.counts === product.spec.northStar?.name,
        ),
      });
      const items = waiting(product, { changes, keeps, setup });
      const { competitors: _c, setup: _s, ...shown } = product;
      return {
        product: {
          ...shown,
          repos: product.repos.map((r) => ({
            ...r,
            isHq: ownRelease.isHq(r.repo),
          })),
          mayDecide:
            isAdmin || (Boolean(userId) && product.responsibleId === userId),
          needsYou: items.length,
          // What people code themselves, from the first word until it is merged.
          coding: changes.filter(
            (c) => c.coder && CODED_BY_PEOPLE.includes(c.status),
          ).length,
          openBugs: bugsOf.length,
          keeps,
          usage: usageOf.map(toUsage),
          nextCheckAt:
            product.stage === "on"
              ? (routineRows.find((r) => r.product_id === product.id)
                  ?.next_at ?? null)
              : null,
        },
        items,
        setup,
      };
    });
  }

  async function people(productId) {
    const rows = await db.queryAll(
      "SELECT * FROM pm_people WHERE product_id = ? ORDER BY week ASC",
      [productId],
    );
    const weeks = [...new Set(rows.map((r) => r.week))].slice(-8);
    return [...groupBy(rows, "person_id").entries()]
      .map(([personId, own]) => {
        const last = own.at(-1);
        const usesIn = (week) =>
          Number(own.find((r) => r.week === week)?.uses ?? 0);
        return {
          personId,
          name: last.name,
          company: last.company,
          uses: usesIn(weeks.at(-1)),
          weeks: weeks.map((week) => ({ week, uses: usesIn(week) })),
          recordingUrl:
            own.findLast((r) => r.recording_url)?.recording_url ?? "",
        };
      })
      .filter((p) => p.weeks.some((w) => w.uses))
      .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
      .slice(0, 200);
  }

  /** Bugs with the change that fixes each. */
  function bugsWithChanges(bugs, changes) {
    const open = bugs.filter((b) => b.status === "open");
    const closed = bugs
      .filter((b) => b.status !== "open")
      .sort((a, b) => (b.fixedAt ?? "").localeCompare(a.fixedAt ?? ""))
      .slice(0, MOST_CLOSED_BUGS);
    return [...open, ...closed].map((b) => ({
      ...b,
      changeId:
        changes.find((c) => c.bugId === b.id && c.status !== "dropped")?.id ??
        null,
    }));
  }

  return {
    async home(userId) {
      const all = await products(userId);
      const isAdmin = await store.isAdmin(userId);
      const unsorted = await db.queryAll(
        "SELECT * FROM pm_bugs WHERE product_id IS NULL AND status = 'open'",
      );
      const keys = await db.queryAll(
        "SELECT id, name, created_at, last_used_at FROM pm_keys ORDER BY created_at ASC",
      );
      return {
        products: all.map((p) => p.product),
        needsYou: all.flatMap((p) => p.items),
        unsorted: unsorted.map(toBug).sort(byUrgency).slice(0, 200),
        systems: await design.systems(),
        allPaused: await store.allPaused(),
        github: await github.connected(),
        aiConnected: await aiConnected(),
        bolsterSends: keys.some((k) => k.last_used_at),
        // Only admins make and remove them.
        dataKeys: (isAdmin ? keys : []).map((k) => ({
          id: k.id,
          name: k.name,
          createdAt: k.created_at,
          lastUsedAt: k.last_used_at,
        })),
      };
    },

    async detail(userId, productId) {
      const { competitors } = await store.get(productId);
      const { product, setup } = (await products(userId)).find(
        (p) => p.product.id === productId,
      );
      const messages = await db.queryAll(
        "SELECT * FROM pm_messages WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
        [productId, MOST_MESSAGES],
      );
      const changes = await store.changes(productId);
      const bugs = await store.bugs(productId);
      const released = await releases.list(productId);
      const usage = await store.usage(productId);
      return {
        product,
        setup,
        keeps: await store.keeps(productId),
        bugs: bugsWithChanges(bugs, changes),
        changes: (await work.withMockups(productId, changes)).map(shownChange),
        messages: messages.reverse().map((m) => ({
          id: m.id,
          authorId: m.author_id,
          text: m.text,
          changeId: m.change_id,
          mockupId: m.mockup_id,
          pictureIds: JSON.parse(m.pictures_json),
          failed: Boolean(m.failed),
          createdAt: m.created_at,
        })),
        lessons: await store.lessons(productId),
        routines: await spec.routines(productId),
        screens: await design.screens(productId),
        mockups: await design.mockups(productId),
        releases: released.map((release, i) => ({
          ...release,
          ...judge(release, { releases: released, usage, now: Date.now() }),
          // Until the next one, which is before it in this list.
          bugsAfter: bugs.filter(
            (b) =>
              b.reportedAt >= release.at &&
              (i === 0 || b.reportedAt < released[i - 1].at),
          ).length,
        })),
        people: await people(productId),
        competitors,
        spentThisMonth: await asker.spentThisMonth(productId),
        busy: busyWith(productId),
      };
    },

    /** How far the setup of one product is, for the server's own decisions. */
    async setupOf(productId) {
      return (await products(null)).find((p) => p.product.id === productId)
        .setup;
    },
  };
}
