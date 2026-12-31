import { permissionsField } from "./rights.mjs";

/* How each kind of shared workspace data is stored. Loading, first setup and
   later changes all read this one description.

   `fixed` names what cannot be changed once an item exists. `lists` are changed by
   adding and removing entries, so two people adding members at once both succeed. */

const parse = (raw, fallback) => {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

const text = (column, fallback = "") => ({
  column,
  store: (v) => (v === undefined || v === null ? fallback : String(v)),
  load: (v) => v,
});
const optional = (column, empty = undefined) => ({
  column,
  store: (v) => (v ? String(v) : null),
  load: (v) => v || empty,
});
const number = (column, fallback = 0) => ({
  column,
  store: (v) => {
    const n = Number(v ?? fallback);
    return Number.isFinite(n) ? n : fallback;
  },
  load: Number,
});
/** A place in an order, or nothing when it was never given one. */
const place = (column) => ({
  column,
  store: (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v)),
  load: (v) => (v == null ? null : Number(v)),
});
const flag = (column, fallback = false) => ({
  column,
  store: (v) => ((v ?? fallback) ? 1 : 0),
  load: Boolean,
});
const array = (column) => ({
  column,
  store: (v) => JSON.stringify(Array.isArray(v) ? v : []),
  load: (v) => parse(v, []),
});
const object = (column) => ({
  column,
  store: (v) => (v && typeof v === "object" ? JSON.stringify(v) : null),
  load: (v) => parse(v, undefined),
});

export const COLLECTIONS = {
  people: {
    table: "users",
    key: "id",
    order: "created_at ASC, id ASC",
    fields: {
      id: text("id"),
      name: text("name"),
      email: text("email"),
      handle: text("handle"),
      role: text("role", "Member"),
      initials: text("initials"),
      skin: text("skin", "#f2c9a6"),
      hair: text("hair", "#1c1a1b"),
      hairStyle: text("hair_style", "short"),
      shirt: text("shirt", "#084bff"),
      glasses: flag("glasses"),
      activity: text("activity", "Online"),
      zone: text("zone", "Engineering"),
      channelId: optional("channel_id"),
      panel: optional("panel"),
      panelMode: optional("panel_mode"),
      x: number("pos_x", 120),
      y: number("pos_y", 120),
      online: flag("online"),
      permissions: permissionsField,
      reportsTo: optional("reports_to"),
      authority: optional("authority"),
    },
    lists: { permissions: "end" },
    // Where someone stands on the canvas and their reporting line are shared. An email
    // decides who signs in as this person, so it is never open to change here.
    editable: ["x", "y", "reportsTo", "authority"],
    removable: true,
    created: true,
    // One column holds both kinds of picture.
    beforeStore: (p) => ({ ...p, hairStyle: p.avatarId || p.hairStyle }),
    afterLoad: (p) =>
      String(p.hairStyle || "").startsWith("gloopies-")
        ? { ...p, avatarId: p.hairStyle, hairStyle: "short" }
        : p,
  },
  agents: {
    table: "agents",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      handle: text("handle"),
      name: text("name"),
      harness: text("harness"),
      private: flag("is_private"),
      memberIds: array("member_ids_json"),
      status: text("status", "idle"),
      unread: flag("unread"),
      task: text("task", "Ready"),
      avatarId: optional("avatar_id"),
      reportsTo: optional("reports_to"),
      authority: optional("authority"),
      x: number("pos_x", 220),
      y: number("pos_y", 120),
    },
    lists: { memberIds: "end" },
    members: true,
    removable: true,
  },
  canvasWidgets: {
    table: "canvas_widgets",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      type: text("widget_type"),
      x: number("pos_x", 450),
      y: number("pos_y", 260),
      title: optional("title"),
      body: optional("body"),
    },
  },
  channels: {
    table: "channels",
    key: "id",
    order: "created_at ASC, id ASC",
    fields: {
      id: text("id"),
      name: text("name"),
      desc: text("description"),
      private: flag("is_private"),
      memberIds: array("member_ids_json"),
      agentIds: array("agent_ids_json"),
      unread: number("unread"),
      linkedRepos: array("linked_repos_json"),
      files: array("files_json"),
      memory: array("memory_json"),
      position: place("position"),
    },
    lists: {
      memberIds: "end",
      agentIds: "end",
      linkedRepos: "end",
      files: "end",
      memory: "start",
    },
    members: true,
    removable: true,
    created: true,
  },
  sidebarItems: {
    table: "sidebar_items",
    key: "id",
    order: "position ASC, id ASC",
    fields: {
      id: text("id"),
      kind: text("kind"),
      title: {
        column: "title",
        store: (v) => String(v ?? "").slice(0, 60),
        load: (v) => v,
      },
      url: optional("url"),
      appId: optional("app_id"),
      position: place("position"),
      hidden: flag("hidden"),
      private: {
        column: "is_private",
        store: (v) => (v ? 1 : 0),
        load: (v) => (v ? true : undefined),
      },
      ownerId: optional("owner_id"),
      authScope: optional("auth_scope"),
      memberIds: {
        column: "member_ids_json",
        store: (v) =>
          Array.isArray(v) && v.length > 0
            ? JSON.stringify([...new Set(v.map(String))])
            : null,
        load: (v) => {
          if (!v) return undefined;
          try {
            const parsed = JSON.parse(v);
            return Array.isArray(parsed) && parsed.length > 0
              ? parsed
              : undefined;
          } catch {
            return undefined;
          }
        },
      },
    },
    editable: [
      "title",
      "url",
      "position",
      "hidden",
      "private",
      "ownerId",
      "authScope",
      "memberIds",
    ],
    removable: true,
    // Two people can both be the first to change the same built-in item. What the
    // second one sends is added to what is there.
    createAgain: true,
  },
  tasks: {
    table: "tasks",
    key: "id",
    order: "sort_order ASC, id ASC",
    fields: {
      id: text("id"),
      title: text("title"),
      channelId: optional("channel_id", null),
      assigneeId: text("assignee_id"),
      due: text("due", "Today"),
      status: text("status", "todo"),
      source: text("source", "channel"),
    },
    newestFirst: true,
    updated: true,
  },
  brainDocs: {
    table: "brain_docs",
    key: "path",
    order: "path ASC",
    fields: {
      path: text("path"),
      repoId: text("repo_id"),
      title: text("title"),
      folder: text("folder", "General"),
      updated: text("updated_label", "Just now"),
      acl: text("acl", "All employees"),
      restricted: flag("restricted"),
      blob: object("blob_json"),
      summary: text("summary"),
      decisions: array("decisions_json"),
      actions: array("actions_json"),
      gitCommit: text("git_commit", "local"),
    },
  },
  vcsConnections: {
    table: "vcs_connections",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      provider: text("provider"),
      org: text("org"),
      label: text("label"),
      auth: text("auth"),
      reposCount: number("repos_count"),
      isBrainHost: flag("is_brain_host"),
      connected: flag("connected"),
    },
  },
  connectedRepos: {
    table: "repositories",
    key: "id",
    // Agents save to the first brain they may use, so an open one must come first.
    order: "is_private ASC, id ASC",
    fields: {
      id: text("id"),
      name: text("name"),
      vcsId: text("vcs_id"),
      role: text("role"),
      branch: text("branch", "main"),
      access: text("access"),
      agents: text("agents"),
      isBrain: flag("is_brain"),
      private: flag("is_private"),
      s3Prefix: optional("s3_prefix"),
      memberIds: array("member_ids_json"),
    },
    lists: { memberIds: "end" },
    members: true,
  },
  integrations: {
    table: "integrations",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      cls: text("cls"),
      name: text("name"),
      desc: text("description"),
      connected: flag("connected"),
    },
  },
  subscriptions: {
    table: "ai_subscriptions",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      provider: text("provider"),
      plan: text("plan"),
      tier: text("tier"),
      monthlySpend: number("monthly_spend"),
      monthlyCap: number("monthly_cap", 500),
      enabled: flag("enabled"),
    },
  },
  vaultHandles: {
    table: "vault_handles",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      handle: text("handle"),
      scope: text("scope"),
      allowedAgents: text("allowed_agents"),
      authType: text("auth_type"),
      lastUsed: text("last_used"),
    },
  },
  routines: {
    table: "routines",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      name: text("name"),
      cron: text("cron"),
      agent: text("agent"),
      target: text("target"),
      status: text("status"),
      enabled: flag("enabled"),
      skipQuietRuns: flag("skip_quiet_runs", true),
      nonDestructive: flag("non_destructive", true),
      lastDigestHash: optional("last_digest_hash"),
    },
  },
  dashboards: {
    table: "dashboards",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      name: text("name"),
      repo: text("repo"),
      owner: text("owner"),
      updated: text("updated"),
      template: text("template"),
      widgets: array("widgets_json"),
    },
  },
  adTests: {
    table: "ad_tests",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      name: text("name"),
      platform: text("platform"),
      status: text("status"),
      cpa: text("cpa"),
      roas: text("roas"),
      confidence: text("confidence"),
      lift: text("lift"),
    },
  },
  optimizerPlays: {
    table: "optimizer_plays",
    key: "id",
    order: "id ASC",
    fields: {
      id: text("id"),
      title: text("title"),
      impact: text("impact"),
      rationale: text("rationale"),
      applied: flag("applied"),
    },
  },
};

const flagSetting = (fallback) => ({ fallback, clean: Boolean });
const textSetting = (fallback) => ({
  fallback,
  clean: (v) => String(v ?? "").slice(0, 200) || fallback,
});

/* Settings the whole company shares. Light or dark, and the server address, belong
   to a device. They used to be saved here, so one person's choice became everyone's. */
export const SETTINGS = {
  companyName: textSetting("Bolster HQ"),
  defaultMeetingProvider: textSetting("gmeet"),
  autoRecordMeetings: flagSetting(true),
  meetingRetention: textSetting("never"),
  emailRetention: textSetting("never"),
  emailIngressToS3: flagSetting(true),
  emailMonitorAutoTask: flagSetting(true),
  syncEmail: flagSetting(true),
  syncCalendar: flagSetting(true),
  autoMatchMeetings: flagSetting(true),
};

export function fromRow({ fields, afterLoad }, row) {
  const item = {};
  for (const [name, field] of Object.entries(fields))
    item[name] = field.load(row[field.column]);
  return afterLoad ? afterLoad(item) : item;
}

export async function loadCollection(db, collection) {
  const rows = await db.queryAll(
    `SELECT * FROM ${collection.table} ORDER BY ${collection.order}`,
  );
  return rows.map((row) => fromRow(collection, row));
}

/** Adds an item. `extra` holds the columns the item itself does not have. */
export async function insertItem(db, collection, item, extra = {}) {
  const source = collection.beforeStore ? collection.beforeStore(item) : item;
  const row = { ...extra };
  for (const [name, field] of Object.entries(collection.fields))
    row[field.column] = field.store(source[name]);
  const columns = Object.keys(row);
  await db.exec(
    `INSERT INTO ${collection.table} (${columns.join(", ")})
     VALUES (${columns.map(() => "?").join(", ")})`,
    Object.values(row),
  );
}

export async function updateItem(db, { table, key, fields }, id, set, extra) {
  const row = { ...extra };
  for (const [name, value] of Object.entries(set))
    row[fields[name].column] = fields[name].store(value);
  const columns = Object.keys(row);
  if (columns.length === 0) return;
  await db.exec(
    `UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(", ")}
     WHERE ${fields[key].column} = ?`,
    [...Object.values(row), id],
  );
}

const idOf = (entry) => (typeof entry === "string" ? entry : entry?.id);

/** The list with entries added and removed. Adding one that is there changes
    nothing, so entries are never doubled. */
export function changeList(list, { add = [], remove = [] }, place) {
  const have = new Set(list.map(idOf));
  const fresh = add.filter((entry) => !have.has(idOf(entry)));
  const kept = list.filter((entry) => !remove.includes(idOf(entry)));
  return place === "start" ? [...fresh, ...kept] : [...kept, ...fresh];
}

/** Adds or removes a member while the row is held, so nobody's change is lost. */
export async function changeMembers(tx, collection, id, change) {
  const { table, fields } = collection;
  const row = await tx.queryOne(
    `SELECT member_ids_json FROM ${table} WHERE id = ?${tx.rowLock}`,
    [id],
  );
  if (!row) return;
  const members = fields.memberIds.load(row.member_ids_json);
  await updateItem(tx, collection, id, {
    memberIds: changeList(members, change),
  });
}
