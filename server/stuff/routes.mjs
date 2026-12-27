const PREFIX = "/api/v1/stuff";

/** Signed-in routes for Stuff. Returns null when the path is not one of these. */
export async function handleStuffRoute({
  req,
  pathname,
  query,
  userId,
  readBody,
  stuff,
}) {
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return null;
  if (!userId) return { status: 401, body: { error: "Sign in first" } };
  const [part, rawId] = pathname.slice(PREFIX.length + 1).split("/");
  const id = decodeURIComponent(rawId ?? "");
  const ok = (body = { ok: true }) => ({ status: 200, body });
  switch (`${req.method} ${part}${id ? "/:id" : ""}`) {
    case "GET ":
      return ok({
        places: await stuff.list(userId, {
          inFiles: query.get("in") === "files",
        }),
      });
    case "POST places":
      await stuff.place(userId, (await readBody()).moves);
      return ok();
    case "DELETE places/:id":
      await stuff.remove(userId, id);
      return ok();
    case "POST folders":
      return ok({ place: await stuff.addFolder(userId, await readBody()) });
    case "PATCH folders/:id": {
      const body = await readBody();
      if (typeof body?.title === "string") {
        await stuff.renameFolder(userId, id, body.title);
      }
      if (
        typeof body?.private === "boolean" ||
        Array.isArray(body?.memberIds)
      ) {
        await stuff.setFolderAccess(userId, id, body);
      }
      return ok();
    }
    default:
      return { status: 404, body: { error: "Not found" } };
  }
}
