const PREFIX = "/api/v1/apps";

/** Signed-in routes for apps. Returns null when the path is not one of these. */
export async function handleAppRoute({
  req,
  pathname,
  userId,
  origin,
  readBody,
  apps,
}) {
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return null;
  if (!userId) return { status: 401, body: { error: "Sign in first" } };
  const [appId, part, connectionId] = pathname
    .slice(PREFIX.length + 1)
    .split("/")
    .map(decodeURIComponent);
  const ok = (body = { ok: true }) => ({ status: 200, body });
  const at = [appId && ":app", part, connectionId && ":id"].filter(Boolean);
  switch (`${req.method} ${at.join("/")}`) {
    case "GET ":
      return ok({ apps: await apps.list({ userId, origin }) });
    case "POST :app/connections":
      return ok(await apps.connect(userId, appId, await readBody()));
    case "PATCH :app/connections/:id":
      await apps.change(userId, appId, connectionId, await readBody());
      return ok();
    case "DELETE :app/connections/:id":
      await apps.disconnect(userId, appId, connectionId);
      return ok();
    default:
      return { status: 404, body: { error: "Not found" } };
  }
}
