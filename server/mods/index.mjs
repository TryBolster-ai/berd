import crypto from "node:crypto";
import { createBackend } from "./backend/index.mjs";
import { PERMISSIONS } from "./catalog.mjs";
import { clashes, takes } from "./conflicts.mjs";
import { ModError } from "./errors.mjs";
import { checkManifest, readManifest } from "./manifest.mjs";
import { MOD_GUIDE } from "./prompt.mjs";
import { fingerprint, reviewMod } from "./review.mjs";
import { createStorage } from "./storage.mjs";
import { createTables } from "./tables.mjs";
import { writeMod } from "./writer.mjs";

const MAX_CHAT = 60;

/** One person's draft of a mod has keys, data and runs of its own under this. */
const draftSpace = (modId, userId) => `${modId}~${userId}`;
/** Whether a colleague published since this draft was started. */
const replacesNewer = (mod, draft) =>
  (draft.baseVersionId ?? null) !== (mod.live_version_id ?? null);

const now = () => new Date().toISOString();

/**
 * Mods: HQ changed by talking to an agent, the way Bolster's own mods work.
 *
 * A change starts as a draft that runs only for the person who asked. Publishing
 * turns it on for everyone, and every published version is kept so it can be
 * undone. Building needs the "mods.build" permission, which everyone has at first,
 * and anything that changes HQ for others needs "mods.install". Anyone signed in
 * used to be able to publish.
 */
export function createMods({
  db,
  broadcast,
  complete,
  workspaceFor,
  workflows,
  lists,
  files,
  vault,
  may,
}) {
  const storage = createStorage({ db });
  const tables = createTables({ db });
  const active = new Set();

  const row = (id) =>
    db.queryOne("SELECT * FROM hq_mods WHERE id = ?", [String(id ?? "")]);
  const version = async (id) => {
    const v = id
      ? await db.queryOne("SELECT * FROM hq_mod_versions WHERE id = ?", [id])
      : null;
    return v && { ...v, manifest: readManifest(v.manifest_json) };
  };
  const draft = async (modId, ownerId) => {
    const d = await db.queryOne(
      "SELECT * FROM hq_mod_drafts WHERE mod_id = ? AND owner_id = ?",
      [modId, ownerId],
    );
    return (
      d && {
        manifest: d.manifest_json ? readManifest(d.manifest_json) : null,
        baseVersionId: d.base_version_id,
        chat: JSON.parse(d.chat_json),
        writing: Boolean(d.writing),
        review: d.review_json ? JSON.parse(d.review_json) : null,
      }
    );
  };
  const saveDraft = (modId, ownerId, d) =>
    db.exec(
      `INSERT INTO hq_mod_drafts (mod_id, owner_id, manifest_json, base_version_id, chat_json, writing, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(mod_id, owner_id) DO UPDATE SET
         manifest_json = excluded.manifest_json, base_version_id = excluded.base_version_id,
         chat_json = excluded.chat_json, writing = excluded.writing, updated_at = excluded.updated_at`,
      [
        modId,
        ownerId,
        d.manifest ? JSON.stringify(d.manifest) : null,
        d.baseVersionId ?? null,
        JSON.stringify(d.chat.slice(-MAX_CHAT)),
        d.writing ? 1 : 0,
        now(),
      ],
    );
  const announce = (modId, onlyFor = null) =>
    broadcast(
      "mod_changed",
      { modId },
      (userId) => onlyFor === null || userId === onlyFor,
    );

  const NEEDED = {
    "mods.build": "Ask an admin to let you build mods",
    "mods.install": "Ask an admin to let you publish mods",
  };
  const needs = async (userId, permission) => {
    if (!(await may(userId, permission)))
      throw new ModError(NEEDED[permission], 403);
  };

  /** A colleague's unpublished mod answers the same as one that never existed. */
  const open = async (userId, id) => {
    const mod = await row(id);
    const mine = mod && (await draft(mod.id, userId));
    if (!mod || (!mod.live_version_id && !mine))
      throw new ModError("That mod no longer exists", 404);
    return { mod, mine, live: await version(mod.live_version_id) };
  };
  const create = async (userId) => {
    const id = `mod-${crypto.randomUUID()}`;
    await db.exec(
      "INSERT INTO hq_mods (id, live_version_id, enabled, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
      [id, null, 1, userId, now()],
    );
    return id;
  };
  const describe = ({ mod, mine, live }) => ({
    id: mod.id,
    enabled: Boolean(mod.enabled),
    live: live && { manifest: live.manifest, author: live.published_by },
    canUndo: Boolean(live?.previous_id),
    draft: mine?.manifest ?? null,
    chat: mine?.chat ?? [],
    writing: mine?.writing ?? false,
    paused: mod.paused_reason ?? null,
  });
  /** What runs for everyone, or null when the mod is off. */
  const findLive = async (id) => {
    const mod = await row(id);
    const live = mod?.enabled ? await version(mod.live_version_id) : null;
    return (
      live && { mod, manifest: live.manifest, publishedBy: live.published_by }
    );
  };
  const backend = createBackend({
    db,
    vault,
    broadcast,
    complete: (request) => complete({ ...request, effort: "low" }),
    lists,
    files,
    storage,
    tables,
    findLive,
    announce,
  });
  /**
   * What this person's page runs: their own draft when it says so, else what is
   * live. Whose draft it is follows from who is signed in, never from the request.
   * `isAuthor` says whether the mod is this person's own.
   */
  const running = async (userId, id, isDraft) => {
    const { mod, mine, live } = await open(userId, id);
    if (isDraft) {
      if (!mine?.manifest) throw new ModError("That draft is gone", 404);
      await needs(userId, "mods.build");
      return {
        manifest: mine.manifest,
        space: draftSpace(id, userId),
        isAuthor: true,
      };
    }
    if (!live || !mod.enabled) throw new ModError("That mod is off", 404);
    return {
      manifest: live.manifest,
      space: mod.id,
      isAuthor: live.published_by === userId,
    };
  };
  /**
   * Turns a version on for everyone. It starts with a clean slate, whatever the
   * one before it did: a mod that had stopped itself used to stay stopped after
   * going back to a version that works. The web address is made once, so other
   * tools keep reaching the mod over new versions.
   */
  const goLive = (modId, versionId) =>
    db.exec(
      `UPDATE hq_mods SET live_version_id = ?, paused_reason = NULL, failures = 0,
         hook_token = COALESCE(hook_token, ?) WHERE id = ?`,
      [versionId, crypto.randomBytes(20).toString("hex"), modId],
    );
  const othersOf = async (id) => {
    const out = [];
    for (const mod of await db.queryAll(
      "SELECT * FROM hq_mods WHERE enabled = 1 AND live_version_id IS NOT NULL AND id <> ?",
      [id ?? ""],
    )) {
      const { manifest } = await version(mod.live_version_id);
      out.push({ name: manifest.name, manifest });
    }
    return out;
  };

  /** All or none, so an answer that is corrected and sent again adds no twins. */
  const saveWorkflows = async (userId, wanted) => {
    const saved = [];
    try {
      for (const { name, channelId, definition } of wanted)
        saved.push(
          await workflows.save(userId, {
            name,
            channelId,
            definition,
            enabled: false,
          }),
        );
    } catch (err) {
      for (const w of saved) await workflows.remove(userId, w.id);
      throw err;
    }
  };
  const removeAll = async (id, userId) => {
    for (const d of await db.queryAll(
      "SELECT owner_id FROM hq_mod_drafts WHERE mod_id = ?",
      [id],
    ))
      await backend.forget(draftSpace(id, d.owner_id), userId);
    await backend.forget(id, userId);
    for (const table of ["hq_mod_drafts", "hq_mod_versions"])
      await db.exec(`DELETE FROM ${table} WHERE mod_id = ?`, [id]);
    await db.exec("DELETE FROM hq_mods WHERE id = ?", [id]);
  };

  /** One person's draft, and the mod too when nothing of it was published. */
  const dropDraft = async (mod, userId) => {
    if (!mod.live_version_id) return removeAll(mod.id, userId);
    await backend.forget(draftSpace(mod.id, userId), userId);
    await db.exec(
      "DELETE FROM hq_mod_drafts WHERE mod_id = ? AND owner_id = ?",
      [mod.id, userId],
    );
  };

  const mods = {
    permissions: PERMISSIONS,

    async list(userId) {
      const rows = await db.queryAll(
        "SELECT * FROM hq_mods ORDER BY created_at ASC",
      );
      const out = [];
      for (const mod of rows) {
        const mine = await draft(mod.id, userId);
        if (mod.live_version_id || mine)
          out.push(
            describe({ mod, mine, live: await version(mod.live_version_id) }),
          );
      }
      const on = out
        .filter((m) => m.live && m.enabled)
        .map((m) => ({
          id: m.id,
          name: m.live.manifest.name,
          manifest: m.live.manifest,
        }));
      const missingOf = await backend.keys.missing();
      return out.map((m) => {
        const manifest = m.draft ?? m.live?.manifest;
        const others = on.filter((o) => o.id !== m.id);
        return {
          ...m,
          clashes: manifest ? clashes(manifest, others) : [],
          // Names of keys that what runs for everyone still waits for. Every call that
          // needs one fails, and such a mod used to look like one that works.
          missingKeys: missingOf(m.id, m.live?.manifest.server?.keys ?? []),
        };
      });
    },

    /**
     * Starts the agent and returns at once. Writing can take minutes, longer than
     * a browser or load balancer keeps a request open, so the answer arrives as a
     * live update instead.
     */
    async ask(userId, { modId, message, screen }) {
      await needs(userId, "mods.build");
      const text = String(message ?? "")
        .trim()
        .slice(0, 8_000);
      if (!text) throw new ModError("Say what you want to change");
      const id = modId
        ? (await open(userId, modId)).mod.id
        : await create(userId);
      const { live, mine } = modId
        ? await open(userId, id)
        : { live: null, mine: null };
      if (mine?.writing)
        throw new ModError("The agent is still working on the last request");
      const base = {
        manifest: mine?.manifest ?? null,
        baseVersionId: mine?.manifest ? mine.baseVersionId : (live?.id ?? null),
        chat: [...(mine?.chat ?? []), { role: "user", text }],
      };
      await saveDraft(id, userId, { ...base, writing: true });
      announce(id, userId);

      const finish = async (manifest, reply, failed = false) => {
        // Gone if the person deleted it while the agent was working.
        if (!(await draft(id, userId))) return;
        await saveDraft(id, userId, {
          ...base,
          manifest,
          chat: [
            ...base.chat,
            { role: "agent", text: reply, ...(failed ? { failed } : {}) },
          ],
          writing: false,
        });
        announce(id, userId);
      };
      const job = (async () => {
        try {
          const answer = await writeMod({
            complete: (request) => complete({ ...request, userId }),
            accept: (answer) => saveWorkflows(userId, answer.workflows),
            current: base.manifest ?? live?.manifest ?? null,
            chat: base.chat,
            screen,
            workspace: {
              ...(await workspaceFor(userId)),
              // So that a new mod adds to these and does not take their place.
              otherMods: (await othersOf(id)).map(({ manifest }) => ({
                name: manifest.name,
                description: manifest.description,
                inject: manifest.inject,
                pages: manifest.pages,
              })),
            },
          });
          await finish(answer.manifest ?? base.manifest, answer.reply);
        } catch (err) {
          console.error("[mods]", err.message);
          await finish(
            base.manifest,
            err.statusCode
              ? err.message
              : "The model could not be reached. Try again in a moment.",
            true,
          );
        }
      })();
      active.add(job);
      job.finally(() => active.delete(job));
      return { modId: id };
    },

    /** For agents that write the mod themselves, through MCP. */
    async saveDraft(userId, { modId, manifest }) {
      await needs(userId, "mods.build");
      const clean = checkManifest(manifest);
      const id = modId ?? (await create(userId));
      const { live, mine } = modId
        ? await open(userId, id)
        : { live: null, mine: null };
      if (mine?.writing)
        throw new ModError("The agent is still working on this mod");
      await saveDraft(id, userId, {
        manifest: clean,
        baseVersionId: mine?.manifest ? mine.baseVersionId : (live?.id ?? null),
        chat: mine?.chat ?? [],
      });
      announce(id, userId);
      return { modId: id };
    },

    /**
     * What to know before publishing a draft: what an AI reviewer sees in it, what
     * it takes the place of, and which mods want the same spots. Kept, so publishing
     * knows it was shown. A check that could not run is tried again next time.
     */
    async review(userId, id) {
      const { mod, mine } = await open(userId, id);
      if (!mine?.manifest) throw new ModError("There is nothing to publish");
      await needs(userId, "mods.build");
      const print = fingerprint(mine.manifest);
      let { review } = mine;
      if (review?.print !== print || !review.ran) {
        review = {
          print,
          ...(await reviewMod({ complete, manifest: mine.manifest, userId })),
        };
        await db.exec(
          "UPDATE hq_mod_drafts SET review_json = ? WHERE mod_id = ? AND owner_id = ?",
          [JSON.stringify(review), mod.id, userId],
        );
      }
      return {
        findings: review.findings,
        takes: takes(mine.manifest),
        clashes: clashes(mine.manifest, await othersOf(mod.id)),
        replacesNewer: replacesNewer(mod, mine),
      };
    },

    /**
     * `replaceNewer` and `acceptFindings` are the person's yes to a colleague's
     * newer version being replaced, and to publishing despite a serious finding.
     */
    async publish(
      userId,
      id,
      { replaceNewer = false, acceptFindings = false } = {},
    ) {
      const { mod, mine } = await open(userId, id);
      await needs(userId, "mods.install");
      if (!mine?.manifest) throw new ModError("There is nothing to publish");
      if (mine.writing)
        throw new ModError("Wait for the agent to finish first");
      if (!replaceNewer && replacesNewer(mod, mine))
        throw new ModError(
          "Someone published a newer version since you started. Publishing yours will replace it.",
          409,
        );
      const { print, findings } = mine.review ?? {};
      if (print !== fingerprint(mine.manifest))
        throw new ModError("Look at what the check found first", 409);
      if (!acceptFindings && findings?.some((f) => f.level === "stop"))
        throw new ModError("The check found something serious", 409);
      const versionId = `modv-${crypto.randomUUID()}`;
      await db.exec(
        "INSERT INTO hq_mod_versions (id, mod_id, previous_id, manifest_json, published_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [
          versionId,
          mod.id,
          mod.live_version_id ?? null,
          JSON.stringify(checkManifest(mine.manifest)),
          userId,
          now(),
        ],
      );
      const { server } = mine.manifest;
      const space = draftSpace(mod.id, userId);
      // Before it runs for anyone, so its first run finds its keys.
      if (server) await backend.keys.move(space, mod.id, server.keys, userId);
      await goLive(mod.id, versionId);
      await db.exec("UPDATE hq_mods SET enabled = 1 WHERE id = ?", [mod.id]);
      await backend.forget(space, userId);
      await saveDraft(mod.id, userId, { ...mine, manifest: null });
      announce(mod.id);
    },

    async discard(userId, id) {
      const { mod, mine } = await open(userId, id);
      if (mine || !mod.live_version_id) await dropDraft(mod, userId);
      announce(mod.id, userId);
    },

    /** Someone was removed. What they had not published goes, with the keys they
        entered for it: nobody else could see or delete it. Their published mods
        stay, as others use those. */
    async forgetPerson(userId) {
      for (const mod of await db.queryAll(
        `SELECT m.* FROM hq_mods m JOIN hq_mod_drafts d ON d.mod_id = m.id
         WHERE d.owner_id = ?`,
        [userId],
      ))
        await dropDraft(mod, userId);
    },

    /** Goes back to the version before. A mod never published before stays. */
    async undo(userId, id) {
      const { mod, live } = await open(userId, id);
      await needs(userId, "mods.install");
      if (!live?.previous_id)
        throw new ModError("There is no earlier version to go back to");
      await goLive(mod.id, live.previous_id);
      announce(mod.id);
    },

    async setEnabled(userId, id, enabled) {
      const { mod } = await open(userId, id);
      await needs(userId, "mods.install");
      // Turning it on again is also how a mod that paused itself starts again.
      await db.exec(
        "UPDATE hq_mods SET enabled = ?, paused_reason = NULL, failures = 0 WHERE id = ?",
        [enabled ? 1 : 0, mod.id],
      );
      announce(mod.id);
    },

    async remove(userId, id) {
      const { mod } = await open(userId, id);
      // One's own draft was never anyone else's.
      if (mod.live_version_id) await needs(userId, "mods.install");
      await removeAll(mod.id, userId);
      announce(mod.id);
    },

    /** For a mod's page, in the space of what that page runs. */
    storage: {
      async all(userId, id, isDraft) {
        return storage.all((await running(userId, id, isDraft)).space);
      },
      async get(userId, id, key, isDraft) {
        return storage.get((await running(userId, id, isDraft)).space, key);
      },
      async set(userId, id, key, value, isDraft) {
        const { space } = await running(userId, id, isDraft);
        await storage.set(space, key, value);
      },
      async add(userId, id, key, by, isDraft) {
        const { space } = await running(userId, id, isDraft);
        return storage.add(space, key, by);
      },
      async delete(userId, id, key, isDraft) {
        await storage.delete((await running(userId, id, isDraft)).space, key);
      },
    },

    /** Structured database tables for a mod's page, isolated per published/draft space. */
    tables: {
      async names(userId, id, isDraft) {
        return tables.names((await running(userId, id, isDraft)).space);
      },
      async list(userId, id, table, query, isDraft) {
        return tables.list(
          (await running(userId, id, isDraft)).space,
          table,
          query,
        );
      },
      async get(userId, id, table, rowId, isDraft) {
        return tables.get(
          (await running(userId, id, isDraft)).space,
          table,
          rowId,
        );
      },
      async count(userId, id, table, where, isDraft) {
        return tables.count(
          (await running(userId, id, isDraft)).space,
          table,
          where,
        );
      },
      async insert(userId, id, table, data, isDraft) {
        return tables.insert(
          (await running(userId, id, isDraft)).space,
          table,
          data,
        );
      },
      async upsert(userId, id, table, rowId, data, isDraft) {
        return tables.upsert(
          (await running(userId, id, isDraft)).space,
          table,
          rowId,
          data,
        );
      },
      async delete(userId, id, table, rowId, isDraft) {
        await tables.delete(
          (await running(userId, id, isDraft)).space,
          table,
          rowId,
        );
      },
      async clear(userId, id, table, isDraft) {
        await tables.clear((await running(userId, id, isDraft)).space, table);
      },
    },

    /** For a mod's page: the files it may use, see server/files/forMods.mjs. */
    files: {
      async read(userId, id, path, isDraft) {
        const { isAuthor } = await running(userId, id, isDraft);
        return files.read(path, { userId, isAuthor });
      },
      async save(userId, id, change, isDraft) {
        const { isAuthor } = await running(userId, id, isDraft);
        return files.save(change, { userId, isAuthor });
      },
    },

    /** A mod page calling its own server code. */
    async call(userId, id, { fn, input, isDraft }) {
      const { manifest, space } = await running(userId, id, isDraft);
      const person = await db.queryOne("SELECT name FROM users WHERE id = ?", [
        userId,
      ]);
      const value = await backend.call({
        manifest,
        space,
        isDraft,
        fn,
        input,
        user: { id: userId, name: person?.name ?? "" },
      });
      return { value };
    },

    /** Keys, schedules, web address and last runs, for whoever may set them. */
    async backend(userId, id, isDraft) {
      const { mod, mine, live } = await open(userId, id);
      if (!isDraft) await needs(userId, "mods.install");
      return backend.describe({
        mod,
        manifest: isDraft ? mine?.manifest : live?.manifest,
        space: isDraft ? draftSpace(id, userId) : mod.id,
        isDraft,
      });
    },
    async enterKey(userId, id, { name, value, isDraft }) {
      const { mod, mine, live } = await open(userId, id);
      await needs(userId, isDraft ? "mods.build" : "mods.install");
      const manifest = isDraft ? mine?.manifest : live?.manifest;
      await backend.keys.enter(
        isDraft ? draftSpace(id, userId) : mod.id,
        manifest?.server?.keys ?? [],
        { name, value },
        userId,
      );
      announce(mod.id, isDraft ? userId : null);
    },
    receive: backend.receive,
    tick: backend.tick,

    /** Work cut off by a restart is reported instead of spinning forever. */
    async start() {
      backend.start();
      const rows = await db.queryAll(
        "SELECT * FROM hq_mod_drafts WHERE writing = 1",
      );
      for (const r of rows) {
        const d = await draft(r.mod_id, r.owner_id);
        await saveDraft(r.mod_id, r.owner_id, {
          ...d,
          writing: false,
          chat: [
            ...d.chat,
            {
              role: "agent",
              text: "HQ restarted while I was working. Ask again.",
              failed: true,
            },
          ],
        });
      }
    },
    stop: backend.stop,
    /** Resolves when no agent is writing and no mod is running. */
    async idle() {
      while (active.size > 0) await Promise.all([...active]);
      await backend.idle();
    },
  };

  const tool = (name, description, properties, required, run) => ({
    name,
    category: "mods",
    alwaysLoaded: false,
    description,
    inputSchema: { type: "object", properties, required },
    run,
  });
  const text = { type: "string" };
  // Publishing is left out on purpose: a person decides what everyone gets.
  mods.agentTools = [
    tool(
      "describe_mods",
      "How to change Bolster HQ's own interface with a mod, and the mods that exist. Call this before save_mod_draft.",
      {},
      [],
      async (_, userId) => ({
        guide: MOD_GUIDE,
        mods: (await mods.list(userId)).map((m) => ({
          id: m.id,
          enabled: m.enabled,
          clashes: m.clashes,
          manifest: m.draft ?? m.live?.manifest,
        })),
      }),
    ),
    tool(
      "save_mod_draft",
      "Create a mod, or change one by passing modId. It runs only for the person who asked until they publish it in HQ. manifest = the settings JSON plus code, serverCode, css and appCss as text.",
      { modId: text, manifest: { type: "object" } },
      ["manifest"],
      (args, userId) => mods.saveDraft(userId, args),
    ),
  ];
  return mods;
}
