import crypto from "node:crypto";
import { WorkflowError } from "./errors.mjs";

export const FIELD_TYPES = ["text", "textarea", "select", "email", "url"];

const KEY = /^[a-z][a-zA-Z0-9]{0,39}$/;

/** Checks fields shared by lists and forms. Keys become workflow variable names. */
export function checkFields(fields) {
  if (!Array.isArray(fields) || fields.length === 0 || fields.length > 40)
    throw new WorkflowError("Add between 1 and 40 fields");
  const seen = new Set();
  return fields.map((f) => {
    const key = String(f?.key ?? "");
    if (!KEY.test(key) || seen.has(key))
      throw new WorkflowError(
        `"${key}" cannot be a field key. Use a unique camelCase word.`,
      );
    seen.add(key);
    if (!FIELD_TYPES.includes(f.type))
      throw new WorkflowError(
        `Field "${key}" needs a type: ${FIELD_TYPES.join(", ")}`,
      );
    const options = (f.options ?? []).map((o) => String(o).trim());
    if (f.type === "select" && options.filter(Boolean).length === 0)
      throw new WorkflowError(`Field "${key}" needs options`);
    return {
      key,
      label: String(f.label || key).slice(0, 80),
      type: f.type,
      required: Boolean(f.required),
      ...(f.hidden ? { hidden: true } : {}),
      ...(f.type === "select" ? { options: options.filter(Boolean) } : {}),
    };
  });
}

/**
 * Keeps known fields as text. Unknown keys are dropped rather than refused, so a
 * list can lose a field without breaking the workflows that still send it.
 */
export function cleanValues(fields, values) {
  const out = {};
  for (const { key } of fields) {
    if (values?.[key] === undefined) continue;
    const v = values[key];
    out[key] = (
      v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)
    ).slice(0, 20_000);
  }
  return out;
}

const toItem = (row) => ({
  id: row.id,
  listId: row.list_id,
  values: JSON.parse(row.values_json),
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toList = (row) => ({
  id: row.id,
  name: row.name,
  channelId: row.channel_id,
  fields: JSON.parse(row.fields_json),
  createdBy: row.created_by,
  createdAt: row.created_at,
});

/**
 * Lists: a channel's tables of items, such as its bug tracker. The same methods
 * serve people and workflows, so a change starts the same workflows whoever made
 * it.
 */
export function createLists({ db, access, broadcast, emit }) {
  // Changes to one item run one after another. Two workflows often finish
  // together, and each would otherwise overwrite the other's fields.
  const queues = new Map();
  const inOrder = (id, work) => {
    const next = (queues.get(id) ?? Promise.resolve()).then(work, work);
    queues.set(id, next);
    const done = () => queues.get(id) === next && queues.delete(id);
    next.then(done, done);
    return next;
  };

  const getList = async (userId, listId) => {
    const row = await db.queryOne("SELECT * FROM wf_lists WHERE id = ?", [
      String(listId ?? ""),
    ]);
    if (!row || !(await access.canUse(userId, row.channel_id)))
      throw new WorkflowError("That list is not available", 404);
    await access.refresh(row.channel_id);
    return toList(row);
  };
  const getItem = async (userId, itemId) => {
    const row = await db.queryOne("SELECT * FROM wf_list_items WHERE id = ?", [
      String(itemId ?? ""),
    ]);
    if (!row) throw new WorkflowError("That item no longer exists", 404);
    return { item: toItem(row), list: await getList(userId, row.list_id) };
  };
  const announce = (event, list, data) =>
    broadcast(event, { listId: list.id, ...data }, (userId) =>
      access.sees(userId, list.channelId),
    );
  const eventData = (list, item) => ({
    ...item.values,
    listId: list.id,
    itemId: item.id,
  });

  return {
    getList,

    async forUser(userId) {
      const rows = await db.queryAll(
        "SELECT * FROM wf_lists ORDER BY created_at ASC",
      );
      const out = [];
      for (const row of rows)
        if (await access.canUse(userId, row.channel_id)) out.push(toList(row));
      return out;
    },

    async createList(userId, { name, channelId, fields }) {
      await access.requireChannel(userId, channelId);
      const list = {
        id: `list-${crypto.randomUUID()}`,
        name: String(name ?? "")
          .trim()
          .slice(0, 80),
        channelId,
        fields: checkFields(fields),
        createdBy: userId,
        createdAt: new Date().toISOString(),
      };
      if (!list.name) throw new WorkflowError("Give the list a name");
      await db.exec(
        "INSERT INTO wf_lists (id, name, channel_id, fields_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [
          list.id,
          list.name,
          list.channelId,
          JSON.stringify(list.fields),
          userId,
          list.createdAt,
        ],
      );
      announce("list_changed", list, {});
      return list;
    },

    async updateList(userId, listId, { name, fields }) {
      const list = await getList(userId, listId);
      const next = {
        ...list,
        name:
          String(name ?? list.name)
            .trim()
            .slice(0, 80) || list.name,
        fields: fields ? checkFields(fields) : list.fields,
      };
      await db.exec(
        "UPDATE wf_lists SET name = ?, fields_json = ? WHERE id = ?",
        [next.name, JSON.stringify(next.fields), list.id],
      );
      announce("list_changed", next, {});
      return next;
    },

    async items(userId, listId) {
      const list = await getList(userId, listId);
      const rows = await db.queryAll(
        "SELECT * FROM wf_list_items WHERE list_id = ? ORDER BY created_at DESC LIMIT 1000",
        [list.id],
      );
      return rows.map(toItem);
    },

    async findItem(userId, listId, field, value) {
      const wanted = String(value ?? "");
      if (!wanted) return null;
      const items = await this.items(userId, listId);
      return (
        items.find((i) =>
          field === "id" ? i.id === wanted : i.values[field] === wanted,
        ) ?? null
      );
    },

    async createItem(userId, listId, values, { depth = 0 } = {}) {
      const list = await getList(userId, listId);
      const now = new Date().toISOString();
      const item = {
        id: `item-${crypto.randomUUID()}`,
        listId: list.id,
        values: cleanValues(list.fields, values),
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      };
      await db.exec(
        "INSERT INTO wf_list_items (id, list_id, values_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        [item.id, list.id, JSON.stringify(item.values), userId, now, now],
      );
      announce("list_changed", list, { itemId: item.id });
      emit({
        connectorId: "hq",
        type: "item.created",
        channelId: list.channelId,
        depth,
        data: eventData(list, item),
      });
      return item;
    },

    async updateItem(userId, itemId, values, { depth = 0 } = {}) {
      return inOrder(itemId, async () => {
        const { item, list } = await getItem(userId, itemId);
        const patch = cleanValues(list.fields, values);
        const changed = Object.keys(patch).filter(
          (key) => patch[key] !== (item.values[key] ?? ""),
        );
        // Saving the same value is not a change. This is what stops HQ and
        // GitHub from telling each other about one close forever.
        if (changed.length === 0) return item;
        const next = {
          ...item,
          values: { ...item.values, ...patch },
          updatedAt: new Date().toISOString(),
        };
        await db.exec(
          "UPDATE wf_list_items SET values_json = ?, updated_at = ? WHERE id = ?",
          [JSON.stringify(next.values), next.updatedAt, item.id],
        );
        announce("list_changed", list, { itemId: item.id });
        emit({
          connectorId: "hq",
          type: "item.changed",
          channelId: list.channelId,
          depth,
          data: { ...eventData(list, next), changed },
        });
        return next;
      });
    },

    async deleteItem(userId, itemId) {
      const { item, list } = await getItem(userId, itemId);
      await db.exec("DELETE FROM wf_list_items WHERE id = ?", [item.id]);
      announce("list_changed", list, { itemId: item.id });
    },
  };
}
