import crypto from "node:crypto";
import { PERMISSIONS } from "./catalog.mjs";
import { ModError, checkManifest } from "./manifest.mjs";
import { MOD_GUIDE } from "./prompt.mjs";
import { writeMod } from "./writer.mjs";

const MAX_CHAT = 60;
const MAX_VALUE = 100_000;
const MAX_KEYS = 1_000;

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
  may,
}) {
  const active = new Set();

  const row = (id) =>
    db.queryOne("SELECT * FROM hq_mods WHERE id = ?", [String(id ?? "")]);
  const version = async (id) => {
    const v = id
      ? await db.queryOne("SELECT * FROM hq_mod_versions WHERE id = ?", [id])
      : null;
    return v && { ...v, manifest: JSON.parse(v.manifest_json) };
  };
  const draft = async (modId, ownerId) => {
    const d = await db.queryOne(
      "SELECT * FROM hq_mod_drafts WHERE mod_id = ? AND owner_id = ?",
      [modId, ownerId],
    );
    return (
      d && {
        manifest: d.manifest_json ? JSON.parse(d.manifest_json) : null,
        baseVersionId: d.base_version_id,
        chat: JSON.parse(d.chat_json),
        writing: Boolean(d.writing),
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
    "mods.install": "Ask an admin to publish this or change it for everyone",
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
  });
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
  const removeAll = async (id) => {
    for (const table of ["hq_mod_drafts", "hq_mod_versions", "hq_mod_storage"])
      await db.exec(`DELETE FROM ${table} WHERE mod_id = ?`, [id]);
    await db.exec("DELETE FROM hq_mods WHERE id = ?", [id]);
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
      return out;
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
            workspace: await workspaceFor(userId),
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

    async publish(userId, id, { replaceNewer = false } = {}) {
      const { mod, mine } = await open(userId, id);
      await needs(userId, "mods.install");
      if (!mine?.manifest) throw new ModError("There is nothing to publish");
      if (mine.writing)
        throw new ModError("Wait for the agent to finish first");
      if (
        !replaceNewer &&
        (mine.baseVersionId ?? null) !== (mod.live_version_id ?? null)
      )
        throw new ModError(
          "Someone published a newer version since you started. Publishing yours will replace it.",
          409,
        );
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
      await db.exec(
        "UPDATE hq_mods SET live_version_id = ?, enabled = 1 WHERE id = ?",
        [versionId, mod.id],
      );
      await saveDraft(mod.id, userId, { ...mine, manifest: null });
      announce(mod.id);
    },

    async discard(userId, id) {
      const { mod, mine } = await open(userId, id);
      if (!mod.live_version_id) await removeAll(mod.id);
      else if (mine)
        await db.exec(
          "DELETE FROM hq_mod_drafts WHERE mod_id = ? AND owner_id = ?",
          [mod.id, userId],
        );
      announce(mod.id, userId);
    },

    /** Goes back to the version before. A mod never published before stays. */
    async undo(userId, id) {
      const { mod, live } = await open(userId, id);
      await needs(userId, "mods.install");
      if (!live?.previous_id)
        throw new ModError("There is no earlier version to go back to");
      await db.exec("UPDATE hq_mods SET live_version_id = ? WHERE id = ?", [
        live.previous_id,
        mod.id,
      ]);
      announce(mod.id);
    },

    async setEnabled(userId, id, enabled) {
      const { mod } = await open(userId, id);
      await needs(userId, "mods.install");
      await db.exec("UPDATE hq_mods SET enabled = ? WHERE id = ?", [
        enabled ? 1 : 0,
        mod.id,
      ]);
      announce(mod.id);
    },

    async remove(userId, id) {
      const { mod } = await open(userId, id);
      // One's own draft was never anyone else's.
      if (mod.live_version_id) await needs(userId, "mods.install");
      await removeAll(mod.id);
      announce(mod.id);
    },

    storage: {
      async all(userId, id) {
        const { mod } = await open(userId, id);
        const rows = await db.queryAll(
          "SELECT key, value_json FROM hq_mod_storage WHERE mod_id = ?",
          [mod.id],
        );
        return Object.fromEntries(
          rows.map((r) => [r.key, JSON.parse(r.value_json)]),
        );
      },
      async set(userId, id, key, value) {
        const { mod } = await open(userId, id);
        const name = String(key ?? "").slice(0, 200);
        const json = JSON.stringify(value ?? null);
        if (!name || json.length > MAX_VALUE)
          throw new ModError("That is too much to store in one value");
        const count = await db.queryOne(
          "SELECT COUNT(*) AS n FROM hq_mod_storage WHERE mod_id = ? AND key <> ?",
          [mod.id, name],
        );
        if (Number(count.n) >= MAX_KEYS)
          throw new ModError("This mod has stored as much as it can");
        await db.exec(
          `INSERT INTO hq_mod_storage (mod_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(mod_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
          [mod.id, name, json, now()],
        );
      },
      async delete(userId, id, key) {
        const { mod } = await open(userId, id);
        await db.exec(
          "DELETE FROM hq_mod_storage WHERE mod_id = ? AND key = ?",
          [mod.id, String(key ?? "")],
        );
      },
    },

    /** Work cut off by a restart is reported instead of spinning forever. */
    async start() {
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
    /** Resolves when no agent is writing. */
    async idle() {
      while (active.size > 0) await Promise.all([...active]);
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
          manifest: m.draft ?? m.live?.manifest,
        })),
      }),
    ),
    tool(
      "save_mod_draft",
      "Create a mod, or change one by passing modId. It runs only for the person who asked until they publish it in HQ. manifest = the settings JSON plus code, css and appCss as text.",
      { modId: text, manifest: { type: "object" } },
      ["manifest"],
      (args, userId) => mods.saveDraft(userId, args),
    ),
  ];
  return mods;
}
