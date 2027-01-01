import { WorkflowError } from "./errors.mjs";
import { TEMPLATES } from "./templates.mjs";

const MAX_WEBHOOK_BYTES = 2 * 1024 * 1024;

async function readRaw(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_WEBHOOK_BYTES)
      throw new WorkflowError("That webhook is too large", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Webhooks from outside tools. This is the only workflow route without sign-in:
 * the connection checks the sender instead. Every refusal looks the same, so the
 * address gives nothing away.
 */
export async function handleWebhook({ req, pathname, origin, workflows }) {
  const match = pathname.match(
    /^\/api\/v1\/hooks\/(cn-[a-f0-9]{40})(?:\/([a-f0-9]{40}))?$/,
  );
  if (!match || req.method !== "POST") return null;
  const rawBody = await readRaw(req);
  let events = null;
  try {
    events = await workflows.connections.readWebhook(match[1], {
      token: match[2],
      method: req.method,
      url: `${origin}${pathname}`,
      headers: req.headers,
      rawBody,
    });
  } catch (err) {
    if (!(err instanceof WorkflowError) || err.statusCode !== 404) throw err;
  }
  if (!events) return { status: 401, body: { error: "Not accepted" } };
  // Both may see an event again: when one fails, the sender is told, and sends it once more.
  for (const event of events) {
    await workflows.received(event);
    await workflows.engine.dispatch(event);
  }
  return { status: 202, body: { ok: true } };
}

/** Signed-in routes. Returns null when the path is not one of these. */
export async function handleWorkflowRoute({
  req,
  pathname,
  userId,
  origin,
  readBody,
  workflows,
  apps,
}) {
  const { engine, lists, connections, registry } = workflows;
  const prefix = "/api/v1/workflows";
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return null;
  if (!userId) return { status: 401, body: { error: "Sign in first" } };
  const path = pathname
    .slice(prefix.length + 1)
    .split("/")
    .map(decodeURIComponent);
  const route = `${req.method} ${path.map((p, i) => (i % 2 ? ":id" : p)).join("/")}`;
  const [, id] = path;
  const ok = (body) => ({ status: 200, body });
  const withUrl = async (c) => {
    const path = await connections.webhookPath(c);
    return { ...c, webhookUrl: path ? `${origin}${path}` : "" };
  };
  /** For a tool that cannot sign, the address is the secret, so only an admin gets it,
      as in Apps. Everybody who was signed in used to. */
  const withoutUrl = (c) => ({ ...c, webhookUrl: "" });

  switch (route) {
    case "GET ":
      return ok({
        workflows: await engine.list(userId),
        lists: await lists.forUser(userId),
        connections: await Promise.all(
          (await connections.list()).map(
            (await apps.mayConnect(userId)) ? withUrl : withoutUrl,
          ),
        ),
        connectors: registry.describe(),
        templates: Object.entries(TEMPLATES).map(([key, v]) => ({
          id: key,
          name: v.name,
          description: v.description,
        })),
      });

    case "POST save":
      return ok({ workflow: await engine.save(userId, await readBody()) });
    case "DELETE item/:id":
      await engine.remove(userId, id);
      return ok({ ok: true });
    case "GET item/:id/runs":
      return ok({ runs: await engine.runs(userId, id) });
    case "POST item/:id/submit":
      return ok({
        run: await engine.submitForm(userId, id, (await readBody()).values),
      });
    case "POST runs/:id":
      return ok({ run: await engine.resume(userId, id) });
    /* Tools are connected in Apps now. These two are for the desktop app from before
       that, and follow the same rules because Apps does the work. */
    case "POST connections": {
      const input = await readBody();
      const made = await apps.connect(userId, input.connectorId, input);
      return ok({
        connection: await withUrl(await connections.get(made.id)),
        webhookSecret: made.secret,
      });
    }
    case "DELETE connections/:id": {
      const { connectorId } = await connections.get(id);
      await apps.disconnect(userId, connectorId, id);
      return ok({ ok: true });
    }
    case "POST templates/:id": {
      const template = Object.hasOwn(TEMPLATES, id) ? TEMPLATES[id] : null;
      if (!template) throw new WorkflowError("There is no such template", 404);
      return ok(await template.apply(userId, await readBody(), workflows));
    }
    case "POST lists":
      return ok({ list: await lists.createList(userId, await readBody()) });
    case "PATCH lists/:id":
      return ok({ list: await lists.updateList(userId, id, await readBody()) });
    case "GET lists/:id/items":
      return ok({ items: await lists.items(userId, id) });
    case "POST lists/:id/items":
      return ok({
        item: await lists.createItem(userId, id, (await readBody()).values),
      });
    case "PATCH items/:id":
      return ok({
        item: await lists.updateItem(userId, id, (await readBody()).values),
      });
    case "DELETE items/:id":
      await lists.deleteItem(userId, id);
      return ok({ ok: true });
    default:
      return null;
  }
}
