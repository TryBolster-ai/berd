import { readPicks } from "./agents.mjs";
import { ProductError } from "./errors.mjs";
import { isTimezone, nextRun, readTime, ROUTINES } from "./schedule.mjs";
import {
  DEFAULT_DEPLOY,
  needed,
  newId,
  nowIso,
  text,
  toKeep,
} from "./store.mjs";
import { DEFAULT_UX_TESTING, normalizeUxEvaluation } from "./uxReview.mjs";

const BRANCH = /^[\w./-]{1,120}$/;
const RELEASE_NUM = /^release-(\d{4,})$/i;

function nextReleaseNumberFrom(deploy) {
  let maxNum = Math.max(1000, Number(deploy?.nextReleaseNumber || 1001) - 1);
  for (const target of deploy?.releaseTargets ?? []) {
    const match = RELEASE_NUM.exec(
      String(target?.branch ?? target?.name ?? ""),
    );
    if (match) maxNum = Math.max(maxNum, Number(match[1]));
  }
  return maxNum + 1;
}

function expandEndpointTemplate(template, branch) {
  const clean = text(template, 300) || DEFAULT_DEPLOY.endpointTemplate;
  const slug = branch
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean
    .replaceAll("{branch}", slug || branch)
    .replaceAll("{name}", slug || branch);
}

/** What people decide about a product: its settings, repos, spec and must-keeps. */
export function createSpec({ db, store, github, findModel }) {
  async function keep(productId, id) {
    const row = await db.queryOne(
      "SELECT * FROM pm_keeps WHERE id = ? AND product_id = ?",
      [String(id ?? ""), productId],
    );
    if (!row) throw new ProductError("That must-keep no longer exists", 404);
    return toKeep(row);
  }

  function dollars(value, what) {
    const usd = Number(value);
    if (!(usd >= 1 && usd <= 5_000))
      throw new ProductError(`${what} has to be between $1 and $5,000`);
    return usd;
  }

  async function readRepo(product, input, before) {
    const wanted = { ...before, ...input };
    const repo = needed(wanted.repo, "The repo", 200);
    const connectionId = needed(wanted.connectionId, "The connection", 80);
    if (product.repos.some((r) => r.repo === repo && r.id !== before?.id))
      throw new ProductError(`${repo} is tied to this product already`);
    // Asked now, so that a token without access is found here and not at 6 am.
    const client = await github.open({ connectionId, repo });
    const info = await client.info();
    const branch = async (name, fallback) => {
      const clean = text(name, 120) || fallback;
      if (!BRANCH.test(clean) || !(await client.head(clean)))
        throw new ProductError(`${repo} has no branch ${clean}`);
      return clean;
    };
    return {
      repo: info.full_name,
      connectionId,
      access: wanted.access === "read" ? "read" : "change",
      baseBranch: await branch(wanted.baseBranch, info.default_branch),
      liveBranch: await branch(wanted.liveBranch, info.default_branch),
      folders: (Array.isArray(wanted.folders) ? wanted.folders : [])
        .map((f) => text(f, 200).replace(/^\.?\/+|\/+$/g, ""))
        .filter(Boolean)
        .slice(0, 20),
      note: text(wanted.note, 300),
    };
  }

  return {
    async update(product, patch) {
      const values = {};
      if (patch.name !== undefined)
        values.name = needed(patch.name, "A name", 60);
      if (patch.covers !== undefined) values.covers = text(patch.covers, 500);
      if (patch.words !== undefined)
        values.words_json = JSON.stringify(
          (Array.isArray(patch.words) ? patch.words : [])
            .map((w) => text(w, 40).toLowerCase())
            .filter(Boolean)
            .slice(0, 60),
        );
      if (patch.responsibleId !== undefined) {
        const id = patch.responsibleId;
        if (
          id &&
          !(await db.queryOne("SELECT id FROM users WHERE id = ?", [id]))
        )
          throw new ProductError("That person is not in HQ");
        values.responsible_id = id || null;
      }
      if (patch.paused !== undefined) values.paused = patch.paused ? 1 : 0;
      const names = Object.keys(values);
      if (names.length)
        await db.exec(
          `UPDATE pm_products SET ${names.map((n) => `${n} = ?`).join(", ")} WHERE id = ?`,
          [...Object.values(values), product.id],
        );
      const wanted = patch.settings ?? {};
      const settings = {};
      if (wanted.build !== undefined)
        settings.build = wanted.build === "auto" ? "auto" : "ask";
      if (wanted.changeLimitUsd !== undefined)
        settings.changeLimitUsd = dollars(
          wanted.changeLimitUsd,
          "The limit for a change",
        );
      if (wanted.deepLimitUsd !== undefined)
        settings.deepLimitUsd = dollars(
          wanted.deepLimitUsd,
          "The limit for a deep change",
        );
      if (wanted.monthLimitUsd !== undefined)
        settings.monthLimitUsd = dollars(
          wanted.monthLimitUsd,
          "The limit for a month",
        );
      if (wanted.designSystemId !== undefined) {
        const id = String(wanted.designSystemId);
        if (
          !(await db.queryOne("SELECT id FROM pm_systems WHERE id = ?", [id]))
        )
          throw new ProductError("That design system is gone");
        settings.designSystemId = id;
      }
      if (wanted.deploy && typeof wanted.deploy === "object") {
        const currentDeploy = {
          ...DEFAULT_DEPLOY,
          ...(product.settings?.deploy ?? {}),
        };
        const branchName = (value, fallback) => {
          const clean = text(value, 120) || fallback;
          if (!BRANCH.test(clean))
            throw new ProductError(`"${clean}" is not a valid branch name`);
          return clean;
        };
        const nextNum =
          wanted.deploy.nextReleaseNumber !== undefined
            ? Math.max(
                1001,
                Math.floor(Number(wanted.deploy.nextReleaseNumber) || 1001),
              )
            : currentDeploy.nextReleaseNumber;
        settings.deploy = {
          ...currentDeploy,
          ...(wanted.deploy.autoManage !== undefined
            ? { autoManage: Boolean(wanted.deploy.autoManage) }
            : {}),
          ...(wanted.deploy.liveBranch !== undefined
            ? {
                liveBranch: branchName(
                  wanted.deploy.liveBranch,
                  currentDeploy.liveBranch,
                ),
              }
            : {}),
          ...(wanted.deploy.stagingBranch !== undefined
            ? {
                stagingBranch: branchName(
                  wanted.deploy.stagingBranch,
                  currentDeploy.stagingBranch,
                ),
              }
            : {}),
          ...(wanted.deploy.nextBranch !== undefined
            ? {
                nextBranch: branchName(
                  wanted.deploy.nextBranch,
                  currentDeploy.nextBranch,
                ),
              }
            : {}),
          ...(wanted.deploy.endpointTemplate !== undefined
            ? {
                endpointTemplate:
                  text(wanted.deploy.endpointTemplate, 300) ||
                  DEFAULT_DEPLOY.endpointTemplate,
              }
            : {}),
          nextReleaseNumber: nextNum,
          releaseTargets: Array.isArray(currentDeploy.releaseTargets)
            ? currentDeploy.releaseTargets
            : [],
        };
      }
      if (wanted.uxTesting && typeof wanted.uxTesting === "object") {
        const currentUx = {
          ...DEFAULT_UX_TESTING,
          ...(product.settings?.uxTesting ?? {}),
        };
        const validModes = new Set([
          "video_and_screenshots",
          "video",
          "screenshots",
        ]);
        settings.uxTesting = {
          ...currentUx,
          ...(wanted.uxTesting.enabledByDefault !== undefined
            ? { enabledByDefault: Boolean(wanted.uxTesting.enabledByDefault) }
            : {}),
          ...(wanted.uxTesting.autoHealByDefault !== undefined
            ? {
                autoHealByDefault: Boolean(wanted.uxTesting.autoHealByDefault),
              }
            : {}),
          ...(wanted.uxTesting.captureMode !== undefined &&
          validModes.has(wanted.uxTesting.captureMode)
            ? { captureMode: wanted.uxTesting.captureMode }
            : {}),
          ...(wanted.uxTesting.rules !== undefined
            ? {
                rules:
                  text(wanted.uxTesting.rules, 6_000) ||
                  DEFAULT_UX_TESTING.rules,
              }
            : {}),
        };
      }
      const agents = await readPicks(wanted.agents, findModel);
      if (Object.keys({ ...settings, ...agents }).length)
        await store.updateJson(product.id, "settings_json", (now) => ({
          ...now,
          ...settings,
          agents: { ...now.agents, ...agents },
        }));
      store.announce(product.id);
    },

    async remove(product) {
      if (product.stage === "on")
        throw new ProductError(
          "It has a product manager. Pause it instead, so that its history stays",
        );
      const open = await db.queryOne(
        "SELECT title FROM pm_changes WHERE product_id = ? AND status IN ('queued', 'coding', 'building', 'ready')",
        [product.id],
      );
      if (open)
        throw new ProductError(
          `"${open.title}" is on its way. Drop it first, which closes its pull request`,
        );
      // Its bugs stay, and wait to be sorted to another product.
      await db.exec(
        "UPDATE pm_bugs SET product_id = NULL, joined_to = NULL WHERE product_id = ?",
        [product.id],
      );
      for (const table of [
        "pm_repos",
        "pm_keeps",
        "pm_changes",
        "pm_messages",
        "pm_lessons",
        "pm_routines",
        "pm_screens",
        "pm_mockups",
        "pm_usage",
        "pm_people",
        "pm_releases",
      ])
        await db.exec(`DELETE FROM ${table} WHERE product_id = ?`, [
          product.id,
        ]);
      await db.exec("DELETE FROM pm_products WHERE id = ?", [product.id]);
      store.announce();
    },

    async addRepo(product, input) {
      const repo = await readRepo(product, input);
      await db.exec(
        `INSERT INTO pm_repos
         (id, product_id, connection_id, repo, access, base_branch, live_branch, folders_json, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId("repo"),
          product.id,
          repo.connectionId,
          repo.repo,
          repo.access,
          repo.baseBranch,
          repo.liveBranch,
          JSON.stringify(repo.folders),
          repo.note,
          nowIso(),
        ],
      );
      store.announce(product.id);
    },
    async updateRepo(product, id, input) {
      const before = product.repos.find((r) => r.id === id);
      if (!before) throw new ProductError("That repo is not tied to it", 404);
      const repo = await readRepo(product, input, before);
      await db.exec(
        `UPDATE pm_repos SET connection_id = ?, repo = ?, access = ?, base_branch = ?,
         live_branch = ?, folders_json = ?, note = ? WHERE id = ?`,
        [
          repo.connectionId,
          repo.repo,
          repo.access,
          repo.baseBranch,
          repo.liveBranch,
          JSON.stringify(repo.folders),
          repo.note,
          id,
        ],
      );
      store.announce(product.id);
    },
    async removeRepo(product, id) {
      await db.exec("DELETE FROM pm_repos WHERE id = ? AND product_id = ?", [
        id,
        product.id,
      ]);
      store.announce(product.id);
    },

    /** Creates an isolated single-release staging branch (`release-1xxx`) cleanly off the
        product's live branch and provisions its staging endpoint URL. */
    async createReleaseTarget(product, input = {}) {
      const deploy = {
        ...DEFAULT_DEPLOY,
        ...(product.settings?.deploy ?? {}),
        releaseTargets: Array.isArray(product.settings?.deploy?.releaseTargets)
          ? product.settings.deploy.releaseTargets
          : [],
      };
      const repo =
        (input.repoId
          ? product.repos.find((r) => r.id === input.repoId)
          : null) ??
        product.repos.find((r) => r.access === "change") ??
        product.repos[0];
      const nextNum = nextReleaseNumberFrom(deploy);
      const rawName = text(input.name, 80) || `release-${nextNum}`;
      if (!BRANCH.test(rawName))
        throw new ProductError(
          `"${rawName}" is not a valid release branch name`,
        );
      if (deploy.releaseTargets.some((t) => t.branch === rawName))
        throw new ProductError(`Release target "${rawName}" already exists`);
      const fromBranch =
        text(input.fromBranch, 120) ||
        deploy.liveBranch ||
        repo?.liveBranch ||
        repo?.baseBranch ||
        "main";

      if (repo) {
        const client = await github.open(repo);
        const sourceSha =
          (await client.head(fromBranch)) ??
          (await client.head(repo.liveBranch)) ??
          (await client.head(repo.baseBranch));
        if (!sourceSha)
          throw new ProductError(
            `${repo.repo} has no branch ${fromBranch}`,
            409,
          );
        await client.ensureBranch(rawName, sourceSha);
      }

      const match = RELEASE_NUM.exec(rawName);
      const bumpedNumber = match
        ? Math.max(nextNum + 1, Number(match[1]) + 1)
        : nextNum + 1;
      const target = {
        id: newId("reltarget"),
        name: rawName,
        branch: rawName,
        fromBranch,
        endpointUrl:
          text(input.endpointUrl, 300) ||
          expandEndpointTemplate(deploy.endpointTemplate, rawName),
        createdAt: nowIso(),
      };
      await store.updateJson(product.id, "settings_json", (now) => {
        const prev = { ...DEFAULT_DEPLOY, ...(now.deploy ?? {}) };
        const prevTargets = Array.isArray(prev.releaseTargets)
          ? prev.releaseTargets
          : [];
        return {
          ...now,
          deploy: {
            ...prev,
            nextReleaseNumber: bumpedNumber,
            releaseTargets: [target, ...prevTargets].slice(0, 40),
          },
        };
      });
      store.announce(product.id);
      return { target, nextReleaseNumber: bumpedNumber };
    },

    async removeReleaseTarget(product, targetId) {
      await store.updateJson(product.id, "settings_json", (now) => {
        const prev = { ...DEFAULT_DEPLOY, ...(now.deploy ?? {}) };
        const prevTargets = Array.isArray(prev.releaseTargets)
          ? prev.releaseTargets
          : [];
        return {
          ...now,
          deploy: {
            ...prev,
            releaseTargets: prevTargets.filter((t) => t.id !== targetId),
          },
        };
      });
      store.announce(product.id);
    },

    async updateSpec(product, userId, patch) {
      await store.updateJson(product.id, "spec_json", (spec) => ({
        ...spec,
        ...Object.fromEntries(
          ["purpose", "always", "goal"]
            .filter((key) => patch[key] !== undefined)
            .map((key) => [key, text(patch[key], 1_000)]),
        ),
        updatedBy: userId,
        updatedAt: nowIso(),
      }));
    },

    /** The number before it is kept, because weeks counted with it stay on the graph. */
    async setNorthStar(product, { name, why, turnedDown = [] }, pickedBy) {
      const star = {
        name: needed(name, "The number", 120),
        why: text(why, 600),
        turnedDown,
        pickedBy,
        since: nowIso(),
      };
      await store.updateJson(product.id, "spec_json", (spec) => ({
        ...spec,
        northStar: star,
        oldNorthStars: [
          ...(spec.northStar && spec.northStar.name !== star.name
            ? [spec.northStar]
            : []),
          ...(spec.oldNorthStars ?? []),
        ].slice(0, 20),
      }));
    },

    async updateKeep(product, id, patch) {
      const now = await keep(product.id, id);
      await db.exec(
        "UPDATE pm_keeps SET text = ?, place = ?, why = ? WHERE id = ?",
        [
          patch.text === undefined
            ? now.text
            : needed(patch.text, "What customers can do", 400),
          patch.place === undefined ? now.place : text(patch.place, 300),
          patch.why === undefined ? now.why : text(patch.why, 600),
          id,
        ],
      );
      store.announce(product.id);
    },
    async confirmKeep(product, id, userId) {
      await keep(product.id, id);
      // Also how one that was dropped comes back.
      await db.exec(
        `UPDATE pm_keeps SET confirmed_by = ?, confirmed_at = ?, dropped_by = NULL,
         dropped_at = NULL, dropped_why = '' WHERE id = ?`,
        [userId, nowIso(), id],
      );
      store.announce(product.id);
    },
    async dropKeep(product, id, userId, why) {
      await keep(product.id, id);
      await db.exec(
        "UPDATE pm_keeps SET dropped_by = ?, dropped_at = ?, dropped_why = ? WHERE id = ?",
        [userId, nowIso(), needed(why, "The reason", 600), id],
      );
      store.announce(product.id);
    },
    /** Only for a line nobody confirmed. What was confirmed can be dropped, which keeps
        who did it and why. */
    async removeKeep(product, id) {
      const now = await keep(product.id, id);
      if (now.confirmedAt)
        throw new ProductError("It was confirmed. Drop it, with the reason");
      await db.exec("DELETE FROM pm_keeps WHERE id = ?", [id]);
      store.announce(product.id);
    },

    async routines(productId) {
      const rows = await db.queryAll(
        "SELECT * FROM pm_routines WHERE product_id = ?",
        [productId],
      );
      return Object.entries(ROUTINES).flatMap(
        ([kind, { name, help, when }]) => {
          const row = rows.find((r) => r.kind === kind);
          return row
            ? [
                {
                  kind,
                  name,
                  help,
                  when,
                  enabled: Boolean(row.enabled),
                  time: row.time,
                  timezone: row.timezone,
                  nextAt: row.next_at,
                  lastAt: row.last_at,
                  lastNote: row.last_note,
                },
              ]
            : [];
        },
      );
    },
    async addRoutines(productId, timezone) {
      const zone = isTimezone(timezone) ? timezone : "America/Edmonton";
      for (const [kind, { time }] of Object.entries(ROUTINES))
        await db.exec(
          `INSERT INTO pm_routines (product_id, kind, enabled, time, timezone, next_at, last_note)
           VALUES (?, ?, 1, ?, ?, ?, '') ON CONFLICT (product_id, kind) DO NOTHING`,
          [
            productId,
            kind,
            time,
            zone,
            nextRun(kind, { time, timezone: zone, after: new Date() }),
          ],
        );
    },
    async updateRoutine(productId, kind, patch) {
      const now = (await this.routines(productId)).find((r) => r.kind === kind);
      if (!now) throw new ProductError("There is no such routine", 404);
      const time = patch.time === undefined ? now.time : readTime(patch.time);
      if (!time) throw new ProductError("Give the time as 06:00");
      const timezone = patch.timezone ?? now.timezone;
      if (!isTimezone(timezone))
        throw new ProductError(`${timezone} is not a time zone`);
      await db.exec(
        "UPDATE pm_routines SET enabled = ?, time = ?, timezone = ?, next_at = ? WHERE product_id = ? AND kind = ?",
        [
          (patch.enabled ?? now.enabled) ? 1 : 0,
          time,
          timezone,
          nextRun(kind, {
            time,
            timezone,
            after: new Date(),
            last: now.lastAt,
          }),
          productId,
          kind,
        ],
      );
      store.announce(productId);
    },

    /** Creates or updates a stored User Flow on the product's spec. Automatically called
        when an agent creates a new component/screen/page, or edited by a person in Spec. */
    async upsertUserFlow(product, userId, input = {}) {
      const name = needed(input.name, "A flow name", 120);
      const componentOrScreen = text(input.componentOrScreen, 120) || name;
      const paths = (Array.isArray(input.paths) ? input.paths : [])
        .map((p) => text(p, 240).replace(/^\.?\/+/, ""))
        .filter(Boolean)
        .slice(0, 30);
      const existingList = Array.isArray(product.spec?.userFlows)
        ? product.spec.userFlows
        : [];
      const wantedId = text(input.id, 80);
      const match =
        (wantedId && existingList.find((f) => f.id === wantedId)) ||
        existingList.find((f) => f.name.toLowerCase() === name.toLowerCase());
      const flow = {
        id: match?.id ?? newId("flow"),
        name,
        componentOrScreen,
        paths: paths.length ? paths : (match?.paths ?? []),
        route:
          input.route !== undefined
            ? text(input.route, 240)
            : (match?.route ?? ""),
        why:
          input.why !== undefined ? text(input.why, 1_500) : (match?.why ?? ""),
        how:
          input.how !== undefined ? text(input.how, 2_500) : (match?.how ?? ""),
        successCriteria:
          input.successCriteria !== undefined
            ? text(input.successCriteria, 1_500)
            : (match?.successCriteria ?? ""),
        uxNotes:
          input.uxNotes !== undefined
            ? text(input.uxNotes, 1_500)
            : (match?.uxNotes ?? ""),
        autoGenerated:
          input.autoGenerated !== undefined
            ? Boolean(input.autoGenerated)
            : (match?.autoGenerated ?? false),
        updatedAt: nowIso(),
        updatedBy: userId || null,
      };
      await store.updateJson(product.id, "spec_json", (now) => {
        const list = Array.isArray(now.userFlows) ? now.userFlows : [];
        const next = list.some((f) => f.id === flow.id)
          ? list.map((f) => (f.id === flow.id ? flow : f))
          : [...list, flow];
        return { ...now, userFlows: next, updatedAt: nowIso() };
      });
      store.announce(product.id);
      return flow;
    },

    async removeUserFlow(product, flowId) {
      await store.updateJson(product.id, "spec_json", (now) => ({
        ...now,
        userFlows: (Array.isArray(now.userFlows) ? now.userFlows : []).filter(
          (f) => f.id !== flowId,
        ),
        updatedAt: nowIso(),
      }));
      store.announce(product.id);
    },

    /** Persists a UX evaluation report (status, findings, videoUrl, screenshots) on a change. */
    async recordUxReview(change, product, input = {}) {
      const currentPlan = change.plan ?? {
        why: "",
        what: change.solution || change.title,
        mustStay: [],
        workedIf: "",
      };
      const uxReview = normalizeUxEvaluation(currentPlan.uxReview, input);
      const nextPlan = { ...currentPlan, uxReview };
      await db.exec(
        "UPDATE pm_changes SET plan_json = ?, updated_at = ? WHERE id = ?",
        [JSON.stringify(nextPlan), nowIso(), change.id],
      );
      store.announce(product.id);
      return uxReview;
    },
  };
}
