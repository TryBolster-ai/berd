import { JsonText, toJson } from "../jsonText.mjs";
import { ModError } from "./errors.mjs";

const HOOKS = "/api/v1/mod-hooks/";
const MAX_HOOK_BYTES = 1024 * 1024;

async function readRaw(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_HOOK_BYTES) throw new ModError("That is too much", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * What other tools send to a mod. The only mod route without sign-in: the address
 * is long, random and the secret itself, because most tools cannot sign in
 * Bolster's way. A mod can check a sender's own signature with `hq.hmac`.
 */
export async function handleModHook({ req, pathname, query, mods }) {
  const token = pathname.startsWith(HOOKS) && pathname.slice(HOOKS.length);
  if (!token || req.method !== "POST") return null;
  const refused = { status: 404, body: { error: "Not found" } };
  if (!/^[a-f0-9]{40}$/.test(token)) return refused;
  const raw = await readRaw(req);
  // The rest of the headers name this server's own surroundings.
  const headers = Object.fromEntries(
    Object.entries(req.headers).filter(([name]) =>
      /signature|event|delivery|timestamp|hook|^content-type$/.test(name),
    ),
  );
  const accepted = await mods.receive(token, {
    raw,
    headers,
    query: Object.fromEntries(query),
  });
  return accepted ? { status: 202, body: { ok: true } } : refused;
}

/** Mod routes, all signed in. Returns null when the path is not one of these. */
export async function handleModRoute({
  req,
  pathname,
  query,
  userId,
  origin,
  readBody,
  mods,
}) {
  const prefix = "/api/v1/mods";
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return null;
  if (!userId) return { status: 401, body: { error: "Sign in first" } };
  const [id = "", action = ""] = pathname
    .slice(prefix.length + 1)
    .split("/")
    .map(decodeURIComponent);
  const isDraft = query.get("draft") === "1";
  const ok = async (work) => ({
    status: 200,
    body: (await work) ?? { ok: true },
  });

  if (!id && req.method === "GET")
    return ok({ mods: await mods.list(userId), permissions: mods.permissions });
  if (id === "ask" && req.method === "POST")
    return ok(mods.ask(userId, await readBody()));
  if (!action && req.method === "DELETE") return ok(mods.remove(userId, id));
  if (action === "storage" && req.method === "GET") {
    const [name, stored] = query.has("key")
      ? ["value", mods.storage.get(userId, id, query.get("key"), isDraft)]
      : ["values", mods.storage.all(userId, id, isDraft)];
    return ok(new JsonText(`{"${name}":${toJson(await stored)}}`));
  }
  if (action === "tables" && req.method === "GET") {
    const table = query.get("table");
    if (!table) {
      return ok({ tables: await mods.tables.names(userId, id, isDraft) });
    }
    let where;
    const rawWhere = query.get("where");
    if (rawWhere) {
      try {
        where = JSON.parse(rawWhere);
      } catch {
        throw new ModError("Invalid where filter JSON");
      }
    }
    return ok(
      mods.tables.list(
        userId,
        id,
        table,
        {
          where,
          orderBy: query.get("orderBy") || undefined,
          desc: query.get("desc") !== "0",
          limit: query.get("limit") ? Number(query.get("limit")) : undefined,
          offset: query.get("offset") ? Number(query.get("offset")) : undefined,
        },
        isDraft,
      ),
    );
  }
  if (action === "file" && req.method === "GET") {
    const file = mods.files.read(userId, id, query.get("path"), isDraft);
    return ok(file.then((found) => ({ file: found })));
  }
  if (action === "backend" && req.method === "GET") {
    const { hookToken, ...rest } = await mods.backend(userId, id, isDraft);
    const hookUrl = hookToken && `${origin}${HOOKS}${hookToken}`;
    return ok({ ...rest, hookUrl });
  }
  if (req.method !== "POST") return null;

  const body = await readBody();
  switch (action) {
    case "call":
      return ok(
        mods.call(userId, id, { fn: body.fn, input: body.input, isDraft }),
      );
    case "file":
      return ok(
        mods.files
          .save(
            userId,
            id,
            { path: body.path, title: body.title, text: body.text },
            isDraft,
          )
          .then((file) => ({ file })),
      );
    case "key":
      return ok(
        mods.enterKey(userId, id, {
          name: body.name,
          value: body.value,
          isDraft,
        }),
      );
    case "review":
      return ok(mods.review(userId, id));
    case "publish":
      return ok(mods.publish(userId, id, body));
    case "discard":
      return ok(mods.discard(userId, id));
    case "undo":
      return ok(mods.undo(userId, id));
    case "enabled":
      return ok(mods.setEnabled(userId, id, body.enabled));
    case "tables":
      switch (body.action) {
        case "get":
          return ok({
            row: await mods.tables.get(
              userId,
              id,
              body.table,
              body.id,
              isDraft,
            ),
          });
        case "count":
          return ok({
            count: await mods.tables.count(
              userId,
              id,
              body.table,
              body.where,
              isDraft,
            ),
          });
        case "insert":
          return ok({
            row: await mods.tables.insert(
              userId,
              id,
              body.table,
              body.row,
              isDraft,
            ),
          });
        case "upsert":
          return ok({
            row: await mods.tables.upsert(
              userId,
              id,
              body.table,
              body.id,
              body.row,
              isDraft,
            ),
          });
        case "delete":
          return ok(
            mods.tables.delete(userId, id, body.table, body.id, isDraft),
          );
        case "clear":
          return ok(mods.tables.clear(userId, id, body.table, isDraft));
        default:
          throw new ModError(`Unknown table action "${body.action}"`);
      }
    case "storage":
      if ("add" in body)
        return ok(
          mods.storage
            .add(userId, id, body.key, body.add, isDraft)
            .then((value) => ({ value })),
        );
      return ok(
        "value" in body
          ? mods.storage.set(userId, id, body.key, body.value, isDraft)
          : mods.storage.delete(userId, id, body.key, isDraft),
      );
    default:
      return null;
  }
}
