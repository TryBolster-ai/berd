import crypto from "node:crypto";
import { ModError } from "../errors.mjs";
import { checkRequest, sendRequest } from "./egress.mjs";

/** For an answer to a request that carried no key. */
const UNCHANGED = { text: (v) => v, json: (v) => v };
const MAX_AI = 5;
const MAX_POSTS = 10;
const MAX_FETCHES = 50;

const time = () =>
  new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const text = (v, max) => String(v ?? "").slice(0, max);

/** What `hq.read` returns on the server. The shapes are those of the page. */
const READS = {
  people: ({ people }) =>
    people.map(({ id, name, handle, role, online, activity }) => ({
      id,
      name,
      handle,
      role,
      online,
      activity,
    })),
  agents: ({ agents }) =>
    agents.map(({ id, name, handle, status, task }) => ({
      id,
      name,
      handle,
      status,
      task,
    })),
  channels: ({ channels }) =>
    channels.map(({ id, name, desc }) => ({ id, name, desc })),
  tasks: ({ tasks }) =>
    tasks.map(({ id, title, status, assigneeId, due, channelId }) => ({
      id,
      title,
      status,
      assigneeId,
      due,
      channelId,
    })),
  files: ({ files }) =>
    files.map(({ path, title, summary, updated }) => ({
      path,
      title,
      summary,
      updated,
    })),
  messages: ({ messages }, { channelId }) =>
    (Object.hasOwn(messages, channelId) ? messages[channelId] : [])
      .slice(-200)
      .map((m) => ({
        id: m.id,
        author: m.author,
        isAgent: m.isAgent,
        time: m.time,
        text: m.text,
        replyCount: m.replies.length,
      })),
};
export const SERVER_READS = [...Object.keys(READS), "lists", "items"];

/** Only what everyone in the workspace may see. */
function openOnly(snapshot) {
  const open = (list) => list.filter((x) => !x.private);
  const channels = open(snapshot.channels);
  const ids = new Set(channels.map((c) => c.id));
  const repos = new Set(open(snapshot.connectedRepos).map((r) => r.id));
  return {
    people: snapshot.people,
    agents: open(snapshot.agents),
    channels,
    tasks: snapshot.tasks.filter((t) => ids.has(t.channelId)),
    files: Object.values(snapshot.brainDocs).filter(
      (d) => repos.has(d.repoId) && !d.restricted,
    ),
    messages: Object.fromEntries(
      Object.entries(snapshot.messages).filter(([key]) => ids.has(key)),
    ),
  };
}

/**
 * Everything a mod's server code can ask of HQ, for one run.
 *
 * It sees open channels only, whoever set it off. Its answers and what it stores
 * reach everyone who uses the mod, and nobody is there to notice what it reads.
 */
export function createHost({
  db,
  broadcast,
  complete,
  lists,
  keys,
  storage,
  manifest,
  space,
  userId,
}) {
  const { hosts, keys: keySpecs } = manifest.server;
  const need = (permission) => {
    if (!manifest.permissions.includes(permission))
      throw new ModError(`The mod does not have "${permission}"`);
  };
  const used = { ai: 0, post: 0, fetch: 0 };
  const count = (what, max) => {
    used[what] += 1;
    if (used[what] > max)
      throw new ModError(`One run can do this at most ${max} times`);
  };
  let loaded;
  const open = () => {
    loaded ??= db.loadWorkspaceSnapshot().then(openOnly);
    return loaded;
  };
  const openLists = async () => {
    const ids = new Set((await open()).channels.map((c) => c.id));
    return (await lists.forUser(userId)).filter((l) => ids.has(l.channelId));
  };

  const ops = {
    async read(what, query) {
      need(`read:${what}`);
      if (what === "lists")
        return (await openLists()).map(({ id, name, channelId, fields }) => ({
          id,
          name,
          channelId,
          fields,
        }));
      if (what === "items") {
        const list = (await openLists()).find((l) => l.id === query?.listId);
        if (!list) throw new ModError("That list is not available to this mod");
        return (await lists.items(userId, list.id)).map(
          ({ id, values, createdAt }) => ({ id, values, createdAt }),
        );
      }
      if (!Object.hasOwn(READS, what))
        throw new ModError(`Server code cannot read "${what}"`);
      return READS[what](await open(), query ?? {});
    },

    async post(message) {
      need("server:post");
      count("post", MAX_POSTS);
      const channelId = String(message?.channelId ?? "");
      if (!(await open()).channels.some((c) => c.id === channelId))
        throw new ModError("That channel is not available to this mod");
      const body = text(message?.text, 8_000).trim();
      if (!body) throw new ModError("The message is empty");
      // Under the mod's own name, so nobody takes it for a person's words.
      const sent = {
        id: `m-mod-${crypto.randomUUID()}`,
        author: manifest.name,
        badge: "Mod",
        isAgent: true,
        time: time(),
        text: body,
        reactions: [],
        replies: [],
      };
      await db.insertMessage(channelId, sent);
      broadcast(
        "message_created",
        { threadKey: channelId, message: sent },
        () => true,
      );
      return { messageId: sent.id };
    },

    async ai(prompt) {
      need("server:ai");
      count("ai", MAX_AI);
      const result = await complete({
        prompt: text(prompt, 100_000),
        maxTokens: 4_000,
        userId,
      });
      if (!result.live) throw new ModError(result.reason);
      return result.text;
    },

    async fetch(request) {
      count("fetch", MAX_FETCHES);
      const { url, method } = checkRequest(request ?? {}, hosts);
      const headers = { "user-agent": "Bolster-HQ-Mod" };
      for (const [name, value] of Object.entries(request.headers ?? {}))
        if (/^[a-z0-9-]+$/i.test(name) && !/^(host|cookie)$/i.test(name))
          headers[name.toLowerCase()] = String(value).replace(/[\r\n]/g, "");
      let body;
      if (request.body !== undefined && request.body !== null) {
        const isText = typeof request.body === "string";
        body = isText ? request.body : JSON.stringify(request.body);
        if (!isText) headers["content-type"] ??= "application/json";
      }
      if (body) headers["content-length"] = Buffer.byteLength(body);
      const key =
        request.key === undefined
          ? null
          : await keys.forRequest(space, keySpecs, request.key, url.hostname);
      Object.assign(headers, key?.headers);
      const res = await sendRequest({ url, method, headers, body });
      const { text: clean, json: cleanJson } = key?.redact ?? UNCHANGED;
      let json = null;
      try {
        json = JSON.parse(res.text);
      } catch {
        // Not JSON. The text says what it is.
      }
      const { location } = res.headers;
      return {
        status: res.status,
        ok: res.status >= 200 && res.status < 300,
        location: location === undefined ? null : clean(location),
        text: json === null ? clean(res.text) : "",
        json: cleanJson(json),
      };
    },

    hmac: (name, value) => keys.sign(space, keySpecs, name, value),
    "storage.all": () => {
      need("storage");
      return storage.all(space);
    },
    "storage.get": (key) => {
      need("storage");
      return storage.get(space, key);
    },
    "storage.set": (key, value) => {
      need("storage");
      return storage.set(space, key, value);
    },
    "storage.add": (key, by) => {
      need("storage");
      return storage.add(space, key, by);
    },
    "storage.delete": (key) => {
      need("storage");
      return storage.delete(space, key);
    },
  };
  return async (op, args) => {
    if (!Object.hasOwn(ops, op)) throw new ModError(`There is no "${op}"`);
    return ops[op](...args);
  };
}
