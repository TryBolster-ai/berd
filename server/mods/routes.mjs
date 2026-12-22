/** Mod routes, all signed in. Returns null when the path is not one of these. */
export async function handleModRoute({
  req,
  pathname,
  userId,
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
  const ok = async (work) => ({
    status: 200,
    body: (await work) ?? { ok: true },
  });

  if (!id && req.method === "GET")
    return ok({ mods: await mods.list(userId), permissions: mods.permissions });
  if (id === "ask" && req.method === "POST")
    return ok(mods.ask(userId, await readBody()));
  if (!action && req.method === "DELETE") return ok(mods.remove(userId, id));
  if (action === "storage" && req.method === "GET")
    return ok({ values: await mods.storage.all(userId, id) });
  if (req.method !== "POST") return null;

  const body = await readBody();
  switch (action) {
    case "publish":
      return ok(mods.publish(userId, id, body));
    case "discard":
      return ok(mods.discard(userId, id));
    case "undo":
      return ok(mods.undo(userId, id));
    case "enabled":
      return ok(mods.setEnabled(userId, id, body.enabled));
    case "storage":
      return ok(
        "value" in body
          ? mods.storage.set(userId, id, body.key, body.value)
          : mods.storage.delete(userId, id, body.key),
      );
    default:
      return null;
  }
}
