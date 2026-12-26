import crypto from "node:crypto";
import { FIRST_PRODUCTS } from "./catalog.mjs";
import { ProductError } from "./errors.mjs";
import { mondayOf } from "./impact.mjs";
import { byUrgency } from "./sorting.mjs";
import { DEFAULT_UX_TESTING } from "./uxReview.mjs";

export const newId = (kind) =>
  `${kind}-${crypto.randomBytes(8).toString("hex")}`;
export const nowIso = () => new Date().toISOString();

/** Text from a request: a string, trimmed and not endless. */
export const text = (value, most = 2_000) =>
  (typeof value === "string" ? value : "").trim().slice(0, most);

/** Text that has to be there. `what` names it in the error. */
export function needed(value, what, most) {
  const clean = text(value, most);
  if (!clean) throw new ProductError(`${what} is missing`);
  return clean;
}

/** The same for a title or a name, which becomes the first line of a commit. */
export const neededLine = (value, what, most) =>
  needed(
    typeof value === "string" ? value.replace(/\s+/g, " ") : "",
    what,
    most,
  );

export const DEFAULT_DEPLOY = {
  autoManage: false,
  liveBranch: "main",
  stagingBranch: "develop",
  nextBranch: "next",
  endpointTemplate: "https://{branch}.staging.bolsterbuilt.com",
  nextReleaseNumber: 1001,
  releaseTargets: [],
};

export const DEFAULT_SETTINGS = {
  build: "ask",
  changeLimitUsd: 10,
  /** The same for a deep change, which has many more agents at it. */
  deepLimitUsd: 40,
  monthLimitUsd: 150,
  /** Picked models by role, as agents.mjs describes them. */
  agents: {},
  designSystemId: "system-bolster",
  deploy: DEFAULT_DEPLOY,
  uxTesting: DEFAULT_UX_TESTING,
};
const EMPTY_SPEC = {
  purpose: "",
  always: "Be the best product of its kind",
  goal: "",
  northStar: null,
  oldNorthStars: [],
  userFlows: [],
  updatedBy: null,
  updatedAt: null,
};

const handleFrom = (name) =>
  name
    .toLowerCase()
    .replace(/&.*$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30) || "product";

/** The words of a name and of what it covers, to sort bugs by until somebody says
    better ones. */
const wordsFrom = (covers) =>
  covers
    .split(/,|\band\b|\n|&/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length > 1)
    .slice(0, 40);

const toRepo = (r) => ({
  id: r.id,
  repo: r.repo,
  connectionId: r.connection_id,
  access: r.access,
  baseBranch: r.base_branch,
  liveBranch: r.live_branch,
  folders: JSON.parse(r.folders_json),
  note: r.note,
});

const toProduct = (r, repos) => {
  const parsedSettings = JSON.parse(r.settings_json);
  return {
    id: r.id,
    name: r.name,
    handle: r.handle,
    covers: r.covers,
    words: JSON.parse(r.words_json),
    position: Number(r.position),
    stage: r.stage,
    paused: Boolean(r.paused),
    responsibleId: r.responsible_id,
    settings: {
      ...DEFAULT_SETTINGS,
      ...parsedSettings,
      deploy: {
        ...DEFAULT_DEPLOY,
        ...(parsedSettings?.deploy ?? {}),
        releaseTargets: Array.isArray(parsedSettings?.deploy?.releaseTargets)
          ? parsedSettings.deploy.releaseTargets
          : [],
      },
      uxTesting: {
        ...DEFAULT_UX_TESTING,
        ...(parsedSettings?.uxTesting ?? {}),
      },
    },
    spec: {
      ...EMPTY_SPEC,
      ...JSON.parse(r.spec_json),
      userFlows: Array.isArray(JSON.parse(r.spec_json)?.userFlows)
        ? JSON.parse(r.spec_json).userFlows
        : [],
    },
    competitors: JSON.parse(r.competitors_json),
    setup: JSON.parse(r.setup_json),
    repos: repos.filter((repo) => repo.product_id === r.id).map(toRepo),
    setupBy: r.setup_by,
    setupAt: r.setup_at,
  };
};

export const toKeep = (r) => ({
  id: r.id,
  text: r.text,
  place: r.place,
  why: r.why,
  confirmedBy: r.confirmed_by,
  confirmedAt: r.confirmed_at,
  droppedBy: r.dropped_by,
  droppedAt: r.dropped_at,
  droppedWhy: r.dropped_why,
});

export const toBug = (r) => ({
  id: r.id,
  productId: r.product_id,
  guessId: r.guess_id,
  source: r.source,
  externalId: r.external_id,
  fromCustomer: Boolean(r.from_customer),
  url: r.url,
  title: r.title,
  body: r.body,
  page: r.page,
  companies: JSON.parse(r.companies_json),
  reports: 1,
  stopsWork: Boolean(r.stops_work),
  nextOnly: Boolean(r.next_only),
  status: r.status,
  joinedTo: r.joined_to,
  sortedBy: r.sorted_by,
  first: Boolean(r.first),
  fixBy: r.fix_by,
  reportedBy: r.reported_by,
  reportedAt: r.reported_at,
  fixedAt: r.fixed_at,
  changeId: null,
});

export const toChange = (r) => ({
  id: r.id,
  productId: r.product_id,
  kind: r.kind,
  status: r.status,
  title: r.title,
  origin: r.origin,
  fromCustomer: Boolean(r.from_customer),
  askedBy: r.asked_by,
  bugId: r.bug_id,
  undoes: r.undoes,
  problem: r.problem,
  solution: r.solution,
  proof: r.proof,
  plan: JSON.parse(r.plan_json),
  approvedBy: r.approved_by,
  approvedAt: r.approved_at,
  repo: r.repo,
  branch: r.branch,
  prNumber: r.pr_number === null ? null : Number(r.pr_number),
  prUrl: r.pr_url,
  sha: r.sha,
  steps: JSON.parse(r.steps_json),
  checks: JSON.parse(r.checks_json),
  files: JSON.parse(r.files_json),
  costUsd: Number(r.cost_usd),
  limitUsd: Number(r.limit_usd),
  task: r.task,
  repairs: Number(r.repairs),
  restarts: Number(r.restarts),
  heartbeatAt: r.heartbeat_at,
  claim: r.claim,
  note: r.note,
  readyAt: r.ready_at,
  mergedAt: r.merged_at,
  liveAt: r.live_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  mockupId: r.mockup_id,
  deep: Boolean(r.deep),
  agents: JSON.parse(r.agents_json),
  coder: JSON.parse(r.coder_json ?? "null"),
  mergedBy: r.merged_by,
  mergeWhenReadyBy: r.merge_when_ready_by ?? null,
});

export const toMessage = (r) => ({
  id: r.id,
  productId: r.product_id,
  authorId: r.author_id,
  text: r.text,
  changeId: r.change_id,
  mockupId: r.mockup_id,
  pictureIds: JSON.parse(r.pictures_json),
  marks: JSON.parse(r.marks_json),
  about: JSON.parse(r.about_json),
  failed: Boolean(r.failed),
  createdAt: r.created_at,
});

/** Which north star Bolster's code counts in a week, "" when none. It goes by when the
    counting reached customers and not by when a person picked another star: until the
    code follows, the numbers are still about the old one. */
export const starIn = (product, week) =>
  (product.setup.counted ?? []).findLast((c) => mondayOf(c.since) <= week)
    ?.name ?? "";

/** What is counted for a week. null and not 0 for what nobody sends. */
const orNull = (value) => (value === null ? null : Number(value));
export const toUsage = (r) => ({
  week: r.week,
  people: Number(r.people),
  uses: Number(r.uses),
  everyone: orNull(r.everyone),
  firstTime: orNull(r.first_time),
  started: orNull(r.started),
  finished: orNull(r.finished),
  failed: orNull(r.failed),
  northStar: r.north_star,
});

/**
 * Products as they are stored, and who may decide about them. Everybody who can sign
 * in may see every product. Rows become objects here and nowhere else.
 */
export function createStore({ db, broadcast, may }) {
  /** Tells every open HQ to read a product again. With nothing, only the lists. */
  const announce = (productId = "") =>
    broadcast("product_changed", { productId });

  const reposOf = (productId) =>
    db.queryAll(
      `SELECT * FROM pm_repos ${productId ? "WHERE product_id = ?" : ""} ORDER BY created_at ASC, id ASC`,
      productId ? [productId] : [],
    );

  async function get(id) {
    const row = await db.queryOne("SELECT * FROM pm_products WHERE id = ?", [
      String(id ?? ""),
    ]);
    if (!row) throw new ProductError("That product no longer exists", 404);
    return toProduct(row, await reposOf(row.id));
  }

  async function list() {
    const rows = await db.queryAll(
      "SELECT * FROM pm_products ORDER BY position ASC, name ASC",
    );
    const repos = await reposOf();
    return rows.map((row) => toProduct(row, repos));
  }

  async function freeHandle(wanted) {
    const taken = new Set(
      (await db.queryAll("SELECT handle FROM pm_products")).map(
        (r) => r.handle,
      ),
    );
    for (let n = 1; ; n++) {
      const handle = n === 1 ? wanted : `${wanted}-${n}`;
      if (!taken.has(handle)) return handle;
    }
  }

  async function create({ name, covers, words, handle }) {
    const product = {
      id: newId("product"),
      name: needed(name, "A name", 60),
      covers: text(covers, 500),
    };
    const last = await db.queryOne(
      "SELECT MAX(position) AS position FROM pm_products",
    );
    await db.exec(
      `INSERT INTO pm_products
       (id, name, handle, covers, words_json, position, stage, paused, settings_json,
        spec_json, competitors_json, setup_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'off', 0, '{}', '{}', ?, '{}', ?)`,
      [
        product.id,
        product.name,
        await freeHandle(handle ?? handleFrom(product.name)),
        product.covers,
        JSON.stringify(words ?? wordsFrom(product.covers)),
        Number(last?.position ?? 0) + 1,
        JSON.stringify({ readAt: null, names: [], rows: [] }),
        nowIso(),
      ],
    );
    return get(product.id);
  }

  const readState = async (key) =>
    (await db.queryOne("SELECT value FROM pm_state WHERE key = ?", [key]))
      ?.value ?? null;
  const writeState = (key, value) =>
    db.exec(
      `INSERT INTO pm_state (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [key, value],
    );

  /** Whether this is the first time ever for `key`. Only one server hears yes, also
      when two of them ask at the same moment during a deploy. */
  const isFirst = async (key) =>
    Boolean(
      await db.queryOne(
        "INSERT INTO pm_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING RETURNING key",
        [key, nowIso()],
      ),
    );

  return {
    announce,
    get,
    list,
    create,
    readState,
    writeState,
    isFirst,
    forget: (key) => db.exec("DELETE FROM pm_state WHERE key = ?", [key]),

    /** Bolster's own products, once. Whoever removes one means it. */
    async seed() {
      if (!(await isFirst("seeded"))) return;
      for (const product of FIRST_PRODUCTS) await create(product);
      announce();
    },

    isAdmin: (userId) => may(userId, "admin"),

    /** Whether someone may press Build it, change must-keeps and finish the setup. */
    decides: async (userId, product) =>
      (Boolean(userId) && product.responsibleId === userId) ||
      may(userId, "admin"),

    async mustDecide(userId, product) {
      if (await this.decides(userId, product)) return;
      throw new ProductError(
        "Only the person responsible for this product or an admin can do that",
        403,
      );
    },

    async mustBeAdmin(userId) {
      if (await may(userId, "admin")) return;
      throw new ProductError("Only an admin can do that", 403);
    },

    allPaused: async () => (await readState("paused")) === "yes",
    pauseAll: (paused) => writeState("paused", paused ? "yes" : "no"),

    /**
     * Changes the JSON in one column while nobody else can, because a person and a
     * product manager may both be at it. `change` gets the value and returns the new
     * one.
     */
    async updateJson(productId, column, change) {
      await db.transaction(async (tx) => {
        const row = await tx.queryOne(
          `SELECT ${column} AS value FROM pm_products WHERE id = ?${tx.rowLock}`,
          [productId],
        );
        if (!row) throw new ProductError("That product no longer exists", 404);
        await tx.exec(`UPDATE pm_products SET ${column} = ? WHERE id = ?`, [
          JSON.stringify(change(JSON.parse(row.value))),
          productId,
        ]);
      });
      announce(productId);
    },

    async keeps(productId) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_keeps WHERE product_id = ? ORDER BY created_at ASC, id ASC",
        [productId],
      );
      return rows.map(toKeep);
    },

    /** Bugs in the order to fix them, each with its copies counted into it. */
    async bugs(productId) {
      const rows = (
        await db.queryAll(
          productId
            ? "SELECT * FROM pm_bugs WHERE product_id = ?"
            : "SELECT * FROM pm_bugs WHERE product_id IS NULL AND status = 'open'",
          productId ? [productId] : [],
        )
      ).map(toBug);
      const own = new Map(
        rows.filter((b) => !b.joinedTo).map((b) => [b.id, b]),
      );
      for (const copy of rows) {
        const bug = own.get(copy.joinedTo);
        if (!bug) continue;
        bug.reports += 1;
        bug.companies = [...new Set([...bug.companies, ...copy.companies])];
        bug.stopsWork ||= copy.stopsWork && copy.status === "open";
      }
      return [...own.values()].sort(byUrgency);
    },

    async changes(productId) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_changes WHERE product_id = ? ORDER BY created_at DESC, id DESC",
        [productId],
      );
      return rows.map(toChange);
    },

    async change(id) {
      const row = await db.queryOne("SELECT * FROM pm_changes WHERE id = ?", [
        String(id ?? ""),
      ]);
      if (!row) throw new ProductError("That change no longer exists", 404);
      return toChange(row);
    },

    /** The change that this press of Start by this person began, or null. */
    async begunBy(productId, personId, attempt) {
      const row = await db.queryOne(
        "SELECT * FROM pm_changes WHERE product_id = ? AND asked_by = ? AND attempt = ?",
        [productId, personId, attempt],
      );
      return row ? toChange(row) : null;
    },

    async usage(productId) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_usage WHERE product_id = ? ORDER BY week ASC",
        [productId],
      );
      return rows.map(toUsage);
    },

    async lessons(productId) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_lessons WHERE product_id = ? ORDER BY created_at DESC, id DESC",
        [productId],
      );
      return rows.map((r) => ({
        id: r.id,
        text: r.text,
        learnedFrom: r.learned_from,
      }));
    },

    async addLesson(productId, words, learnedFrom) {
      await db.exec(
        "INSERT INTO pm_lessons (id, product_id, text, learned_from, created_at) VALUES (?, ?, ?, ?, ?)",
        [
          newId("lesson"),
          productId,
          needed(words, "The lesson", 400),
          learnedFrom,
          nowIso(),
        ],
      );
    },

    async addKeep(productId, { text: words, place, why }, confirmedBy) {
      const id = newId("keep");
      await db.exec(
        `INSERT INTO pm_keeps
         (id, product_id, text, place, why, confirmed_by, confirmed_at, dropped_why, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)`,
        [
          id,
          productId,
          needed(words, "What customers can do", 400),
          text(place, 300),
          text(why, 600),
          confirmedBy,
          confirmedBy ? nowIso() : null,
          nowIso(),
        ],
      );
      return id;
    },

    async nameOf(userId) {
      const row = await db.queryOne("SELECT name FROM users WHERE id = ?", [
        String(userId ?? ""),
      ]);
      return row?.name ?? "Someone";
    },

    async personOf(userId) {
      const row = await db.queryOne(
        "SELECT name, email FROM users WHERE id = ?",
        [String(userId ?? "")],
      );
      return {
        name: row?.name || "Bolster HQ",
        email: row?.email || "hq@bolsterbuilt.com",
      };
    },
  };
}
