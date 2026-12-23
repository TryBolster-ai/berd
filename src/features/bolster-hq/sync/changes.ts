import type { ChatMessage, NotepadBlock, PersistedHqData } from "../types";

/* What one person changed, as small steps the server can apply beside everyone
   else's. HQ used to send its whole view of the workspace after each click, which
   deleted whatever that view did not hold. */

type Fields = Record<string, unknown>;
type Item = Fields;
type ListEntry = string | { id: string };

export interface ListEdit {
  add: ListEntry[];
  remove: string[];
}

export interface NotepadLine {
  block: NotepadBlock;
  after: string | null;
}

export interface WorkspaceChange {
  id: string;
  collection: string;
  key: string;
  op: "create" | "update" | "delete" | "put" | "react";
  value?: Item;
  set?: Fields;
  lists?: Record<string, ListEdit>;
  lines?: NotepadLine[];
  /** For changes to a message: the conversation it is in. */
  threadKey?: string;
  /** For a reaction: which, and whether it is being given or taken back. */
  label?: string;
  on?: boolean;
}

export type NewChange = Omit<WorkspaceChange, "id">;

const SETTINGS = [
  "companyName",
  "defaultMeetingProvider",
  "autoRecordMeetings",
  "meetingRetention",
  "emailRetention",
  "emailIngressToS3",
  "emailMonitorAutoTask",
  "syncEmail",
  "syncCalendar",
  "autoMatchMeetings",
] as const;

interface Collection {
  key: string;
  /** The only fields to send. Without it, all of them. */
  only?: string[];
  /** Fields that stay on this device. */
  local?: string[];
  /** Lists sent as what was added and removed, so that two people adding members
      at the same time both succeed. */
  lists?: Record<string, "start" | "end">;
  /** Where a new item is shown. */
  place?: "start";
  /** A new item may hold only some fields. The rest stay as a colleague, who was
      first to add the same one, left them. The server does the same. */
  partial?: boolean;
}

const members = { memberIds: "end" } as const;

/* In this order, because an item can need one before it: a notepad needs its
   person. The server keeps the matching list in workspace/collections.mjs. */
const COLLECTIONS = {
  people: {
    key: "id",
    only: ["x", "y", "permissions"],
    lists: { permissions: "end" },
  },
  channels: {
    key: "id",
    local: ["unread"],
    lists: {
      ...members,
      agentIds: "end",
      linkedRepos: "end",
      files: "end",
      memory: "start",
    },
  },
  sidebarItems: { key: "id", partial: true },
  agents: { key: "id", lists: members },
  connectedRepos: { key: "id", lists: members },
  canvasWidgets: { key: "id" },
  tasks: { key: "id", place: "start" },
  brainDocs: { key: "path" },
  vcsConnections: { key: "id" },
  integrations: { key: "id" },
  subscriptions: { key: "id" },
  vaultHandles: { key: "id" },
  routines: { key: "id" },
  dashboards: { key: "id", place: "start" },
  adTests: { key: "id" },
  optimizerPlays: { key: "id" },
} satisfies Record<string, Collection>;

type CollectionName = keyof typeof COLLECTIONS;
const NAMES = Object.keys(COLLECTIONS) as CollectionName[];
const specOf = (name: CollectionName): Collection => COLLECTIONS[name];

export type SharedData = Pick<
  PersistedHqData,
  | CollectionName
  | (typeof SETTINGS)[number]
  | "messages"
  | "dailyNotepads"
  | "currentUserId"
  | "isDemoData"
>;

export function pickShared(data: SharedData): SharedData {
  const picked: Fields = {};
  for (const name of [
    ...NAMES,
    ...SETTINGS,
    "messages",
    "dailyNotepads",
    "currentUserId",
    "isDemoData",
  ] as const)
    picked[name] = data[name];
  // A copy saved before there was one, here or on an older server.
  picked.sidebarItems ??= [];
  return picked as unknown as SharedData;
}

const itemsOf = (data: SharedData, name: CollectionName) =>
  Object.values(data[name]) as unknown as Item[];

function withItems(
  data: SharedData,
  name: CollectionName,
  items: Item[],
): SharedData {
  const value =
    name === "brainDocs"
      ? Object.fromEntries(items.map((d) => [d.path, d]))
      : items;
  return { ...data, [name]: value } as unknown as SharedData;
}

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const idOf = (entry: ListEntry) =>
  typeof entry === "string" ? entry : entry.id;

function editBetween(before: ListEntry[], now: ListEntry[]): ListEdit {
  const had = new Set(before.map(idOf));
  const has = new Set(now.map(idOf));
  return {
    add: now.filter((e) => !had.has(idOf(e))),
    remove: before.map(idOf).filter((id) => !has.has(id)),
  };
}

function editList(
  list: ListEntry[],
  { add, remove }: ListEdit,
  place: "start" | "end",
) {
  const has = new Set(list.map(idOf));
  const fresh = add.filter((e) => !has.has(idOf(e)));
  const kept = list.filter((e) => !remove.includes(idOf(e)));
  return place === "start" ? [...fresh, ...kept] : [...kept, ...fresh];
}

function itemChange(
  name: CollectionName,
  before: Item | undefined,
  now: Item,
): NewChange | null {
  const { key, only, local = [], lists = {} } = specOf(name);
  const change = { collection: name, key: String(now[key]) };
  if (!before) return { ...change, op: "create", value: now };
  const set: Fields = {};
  const edits: Record<string, ListEdit> = {};
  for (const field of only ?? Object.keys({ ...before, ...now })) {
    if (field === key || local.includes(field)) continue;
    if (same(before[field], now[field])) continue;
    // `undefined` would not reach the server, and the old value would stay.
    if (!lists[field]) set[field] = now[field] ?? null;
    else {
      const edit = editBetween(
        (before[field] ?? []) as ListEntry[],
        (now[field] ?? []) as ListEntry[],
      );
      if (edit.add.length || edit.remove.length) edits[field] = edit;
    }
  }
  if (!Object.keys(set).length && !Object.keys(edits).length) return null;
  return { ...change, op: "update", set, lists: edits };
}

/**
 * What changed between two views of the workspace.
 *
 * An item missing from the newer view is never reported as deleted. A view can
 * lack an item for many reasons, and guessing wrong would delete it for everyone.
 * Deleting is only ever asked for by name. The same goes for messages, which are
 * not compared at all.
 */
export function changesBetween(
  before: SharedData,
  now: SharedData,
): NewChange[] {
  const changes: NewChange[] = [];
  const set: Fields = {};
  for (const key of [...SETTINGS, "currentUserId"] as const)
    if (!same(before[key], now[key])) set[key] = now[key];
  if (Object.keys(set).length)
    changes.push({ collection: "settings", key: "", op: "update", set });

  for (const name of NAMES) {
    if (before[name] === now[name]) continue;
    const { key } = specOf(name);
    const old = new Map(itemsOf(before, name).map((i) => [i[key], i]));
    for (const item of itemsOf(now, name)) {
      const was = old.get(item[key]);
      const change = was === item ? null : itemChange(name, was, item);
      if (change) changes.push(change);
    }
  }

  for (const [owner, blocks] of Object.entries(now.dailyNotepads)) {
    const old = before.dailyNotepads[owner] ?? [];
    if (old === blocks) continue;
    const lines = blocks.flatMap((block, i): NotepadLine[] => {
      const was = old.find((b) => b.id === block.id);
      return was && same(was, block)
        ? []
        : [{ block, after: blocks[i - 1]?.id ?? null }];
    });
    if (lines.length)
      changes.push({
        collection: "dailyNotepads",
        key: owner,
        op: "put",
        lines,
      });
  }
  return changes;
}

function mapMessage(
  data: SharedData,
  { threadKey = "", key }: NewChange,
  edit: (m: ChatMessage) => ChatMessage[],
): SharedData {
  const list = data.messages[threadKey];
  if (!list?.some((m) => m.id === key)) return data;
  return {
    ...data,
    messages: {
      ...data.messages,
      [threadKey]: list.flatMap((m) => (m.id === key ? edit(m) : [m])),
    },
  };
}

function reacted(m: ChatMessage, label: string, on: boolean): ChatMessage {
  const now = m.reactions.find((r) => r.label === label);
  if (Boolean(now?.mine) === on) return m;
  const next = { label, count: (now?.count ?? 0) + (on ? 1 : -1), mine: on };
  const reactions = now
    ? m.reactions.map((r) => (r === now ? next : r))
    : [...m.reactions, next];
  return { ...m, reactions: reactions.filter((r) => r.count > 0) };
}

function putLines(blocks: NotepadBlock[], lines: NotepadLine[]) {
  const next = [...blocks];
  for (const { block, after } of lines) {
    const at = next.findIndex((b) => b.id === block.id);
    if (at >= 0) {
      next[at] = block;
      continue;
    }
    const previous = next.findIndex((b) => b.id === after);
    next.splice(
      after === null ? 0 : previous < 0 ? next.length : previous + 1,
      0,
      block,
    );
  }
  return next;
}

/** With a new person in every open place and with a notepad. The server does the
    same in one step with adding them. These were separate changes, which left the
    id of someone who was refused on every list. */
function joined(data: SharedData, id: string): SharedData {
  let next = data;
  for (const place of ["channels", "agents", "connectedRepos"] as const)
    next = withItems(
      next,
      place,
      itemsOf(next, place).map((i) => {
        const memberIds = i.memberIds as string[];
        return i.private || memberIds.includes(id)
          ? i
          : { ...i, memberIds: [...memberIds, id] };
      }),
    );
  if (next.dailyNotepads[id]) return next;
  const first: NotepadBlock = { id: `nb-${id}`, type: "note", text: "" };
  return { ...next, dailyNotepads: { ...next.dailyNotepads, [id]: [first] } };
}

/** The workspace with a change made to it. Making the same one twice is the same
    as once, and one to something that is gone does nothing. */
export function withChange(data: SharedData, change: NewChange): SharedData {
  const { collection, key, op } = change;
  if (collection === "messages") {
    if (op === "react")
      return mapMessage(data, change, (m) => [
        reacted(m, change.label ?? "", Boolean(change.on)),
      ]);
    return mapMessage(data, change, (m) =>
      op === "delete"
        ? []
        : [{ ...m, ...(change.set as Partial<ChatMessage>) }],
    );
  }
  if (collection === "settings") {
    // Who is looking is this device's own.
    const { currentUserId: _, ...set } = change.set ?? {};
    return { ...data, ...set } as SharedData;
  }
  if (collection === "dailyNotepads")
    return {
      ...data,
      dailyNotepads: {
        ...data.dailyNotepads,
        [key]: putLines(data.dailyNotepads[key] ?? [], change.lines ?? []),
      },
    };
  if (!Object.hasOwn(COLLECTIONS, collection)) return data;

  const name = collection as CollectionName;
  const spec = specOf(name);
  const items = itemsOf(data, name);
  const now = items.find((i) => i[spec.key] === key);

  if (op === "create") {
    const value = { ...(spec.partial ? now : {}), ...change.value };
    for (const field of spec.local ?? [])
      value[field] = now?.[field] ?? value[field];
    if (now)
      return withItems(
        data,
        name,
        items.map((i) => (i === now ? value : i)),
      );
    const next = withItems(
      data,
      name,
      spec.place === "start" ? [value, ...items] : [...items, value],
    );
    return name === "people" ? joined(next, key) : next;
  }
  if (!now) return data;
  if (op === "delete") {
    let next = withItems(
      data,
      name,
      items.filter((i) => i !== now),
    );
    // The server does the same. Without them, the person would still be listed.
    if (name === "people")
      for (const place of ["channels", "agents", "connectedRepos"] as const)
        next = withItems(
          next,
          place,
          itemsOf(next, place).map((i) => ({
            ...i,
            memberIds: (i.memberIds as string[]).filter((id) => id !== key),
          })),
        );
    if (name === "channels") {
      const { [key]: _, ...messages } = next.messages;
      next = { ...next, messages };
    }
    return next;
  }
  const next: Item = { ...now, ...change.set };
  for (const [field, edit] of Object.entries(change.lists ?? {}))
    next[field] = editList(
      (now[field] ?? []) as ListEntry[],
      edit,
      spec.lists?.[field] ?? "end",
    );
  return withItems(
    data,
    name,
    items.map((i) => (i === now ? next : i)),
  );
}
