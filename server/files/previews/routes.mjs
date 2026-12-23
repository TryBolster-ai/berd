/** Far more than a preview may have, to say so in words. */
const MOST_READ = 1024 * 1024;
const A_YEAR = 365 * 24 * 60 * 60;

/**
 * `/api/v1/files/:id/preview`: what a file looks like, small. Returns null for anything
 * else.
 *
 * Someone who comes back to a folder is not sent it all again: their browser keeps what
 * it got for as long as the list of files says the same `as`. Only for whoever is signed
 * in, as the next person at that computer may not be allowed to see it.
 */
export async function handlePreviewRoute({
  method,
  userId,
  id,
  sub,
  query,
  readBytes,
  previews,
}) {
  switch (`${method} ${sub}`) {
    case "GET ": {
      const preview = await previews.read(userId, id);
      if (!preview) return { status: 200, body: { preview: null } };
      const { tag, mime, data } = preview;
      return {
        status: 200,
        headers: {
          Vary: "Authorization",
          "Cache-Control":
            query.get("as") === tag
              ? `private, max-age=${A_YEAR}, immutable`
              : "private, no-store",
        },
        file: { name: "preview", mime },
        data,
      };
    }
    case "PUT ":
      await previews.give(
        userId,
        id,
        Number(query.get("rev")),
        await readBytes(MOST_READ),
      );
      return { status: 200, body: { ok: true } };
    default:
      return null;
  }
}
