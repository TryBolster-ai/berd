import { handleAgentRoute } from "./agent/routes.mjs";
import { objectIn } from "./bodies.mjs";
import { handleDatabaseRoute } from "./database/routes.mjs";
import { FileError, inPlainWords } from "./errors.mjs";
import { filename } from "./kinds.mjs";
import { web } from "./webCard.mjs";
import { handleLiveRoute } from "./liveRoutes.mjs";
import { handlePreviewRoute } from "./previews/routes.mjs";
import { handleTemplateRoute } from "./templates/routes.mjs";

const PREFIX = "/api/v1/files";
/** The whole file is held in memory while it is saved. */
const MAX_BYTES = 200 * 1024 * 1024;

/** Addresses that are not the id of a file. */
const RESERVED = ["search", "upload", "inbox", "web", "office", "play"];

/** Asked by a video player, which cannot sign in. See playing.mjs. */
const PLAY = `${PREFIX}/play/`;
async function playPart(files, ticket, range) {
  const { file, contentRange, ...content } = await files.playing.read(
    ticket,
    range,
  );
  return {
    ...content,
    headers: {
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      ...(contentRange && { "Content-Range": contentRange }),
    },
    file: { name: filename(file), mime: file.mime },
  };
}

/** Only these reach the rest from a browser. */
const pick = (body, names) =>
  Object.fromEntries(names.filter((n) => n in body).map((n) => [n, body[n]]));

/**
 * Everything about files, all signed in. Returns null for other paths.
 *
 * Handled before HQ loads the rest of the workspace, because pages save with every
 * few letters typed.
 */
export const handleFileRoute = (request) =>
  answer({
    ...request,
    readBody: async () => objectIn(await request.readBody()),
  }).catch((err) => {
    throw inPlainWords(err);
  });

async function answer({
  req,
  url,
  userId,
  readBody,
  readBytes,
  files,
  office,
}) {
  const { pathname, searchParams: query } = url;
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return null;
  if (pathname.startsWith(PLAY) && req.method === "GET")
    return playPart(files, pathname.slice(PLAY.length), req.headers.range);
  if (!userId) return { status: 401, body: { error: "Sign in first" } };
  const [id = "", part = "", sub = "", action = ""] = pathname
    .slice(PREFIX.length + 1)
    .split("/")
    .map(decodeURIComponent);
  const ok = async (work) => ({
    status: 200,
    body: (await work) ?? { ok: true },
  });
  if (part === "agent") {
    const answer = handleAgentRoute({
      method: req.method,
      userId,
      id,
      sub,
      action,
      readBody,
      chats: files.chats,
    });
    if ((await answer) === null) throw new FileError("Not found", 404);
    return ok(answer);
  }
  if (part === "live") {
    const answer = handleLiveRoute({
      method: req.method,
      userId,
      id,
      sub,
      query,
      readBody,
      readBytes: () => readBytes(MAX_BYTES),
      files,
    });
    if ((await answer) === null) throw new FileError("Not found", 404);
    const data = await answer;
    return Buffer.isBuffer(data)
      ? {
          status: 200,
          file: { name: "data", mime: "application/octet-stream" },
          data,
        }
      : ok(answer);
  }
  if (part === "preview") {
    const answer = await handlePreviewRoute({
      method: req.method,
      userId,
      id,
      sub,
      query,
      readBytes,
      previews: files.previews,
    });
    if (!answer) throw new FileError("Not found", 404);
    return answer;
  }
  if (part === "template" || (id === "templates" && !part)) {
    const answer = await handleTemplateRoute({
      method: req.method,
      userId,
      id,
      sub,
      readBody,
      files,
    });
    if (!answer) throw new FileError("Not found", 404);
    return ok(answer);
  }
  if (part === "database")
    return ok(
      handleDatabaseRoute({
        method: req.method,
        userId,
        id,
        sub,
        readBody,
        databases: files.databases,
        tree: files.tree,
      }),
    );
  const {
    tree,
    content,
    pages,
    comments,
    history,
    presence,
    search,
    lookup,
    notices,
    copying,
  } = files;
  const made = async (work) => ok({ file: await tree.get(userId, await work) });

  switch (
    `${req.method} ${id && !RESERVED.includes(id) ? "/:id" : id ? `/${id}` : ""}${part ? `/${part}` : ""}${sub ? "/:sub" : ""}${action ? `/${action}` : ""}`
  ) {
    case "GET ":
      return ok({ files: await tree.list(userId) });
    case "GET /office":
      return ok({ address: office?.addressFor(req) ?? null });
    case "POST ": {
      const body = await readBody();
      return made(
        content.create(
          userId,
          pick(body, [
            "kind",
            "title",
            "icon",
            "cover",
            "parentId",
            "position",
            "access",
            "props",
            "markdown",
            "doc",
          ]),
        ),
      );
    }
    case "POST /upload":
      return made(
        content.upload(
          userId,
          {
            name: query.get("name"),
            parentId: query.get("parentId"),
            access: query.get("access"),
            inPage: query.get("inPage") === "1",
          },
          await readBytes(MAX_BYTES),
        ),
      );
    case "GET /search":
      return ok({ hits: await search.find(userId, query.get("q")) });

    // What another website says about a link, or a picture on it.
    case "GET /web": {
      const address = query.get("url");
      return query.get("as") === "picture"
        ? ((await web.picture(address)) ?? ok({ picture: null }))
        : ok({ card: await web.card(address) });
    }

    case "GET /inbox":
      return ok({ notices: await notices.list(userId) });
    case "POST /inbox": {
      const { id: noticeId, answered } = await readBody();
      return ok(
        noticeId
          ? notices.answer(userId, noticeId, Boolean(answered))
          : notices.read(userId),
      );
    }

    case "GET /:id":
      return ok({ file: await tree.get(userId, id) });
    case "PATCH /:id":
      await tree.update(
        userId,
        id,
        pick(await readBody(), [
          "title",
          "icon",
          "cover",
          "props",
          "parentId",
          "position",
        ]),
      );
      return made(id);
    case "DELETE /:id":
      return ok(tree.remove(userId, id));
    case "POST /:id/trash":
      return ok(tree.trash(userId, id));
    case "POST /:id/untrash":
      return ok(tree.restore(userId, id));
    case "POST /:id/copy":
      return made(
        copying.copy(userId, id, pick(await readBody(), ["parentId", "title"])),
      );

    case "POST /:id/star":
      return ok(tree.star(userId, id, Boolean((await readBody()).on)));
    case "POST /:id/opened":
      return ok(tree.opened(userId, id));

    case "GET /:id/people":
      return ok(tree.people(userId, id));
    case "POST /:id/people":
      await tree.share(
        userId,
        id,
        pick(await readBody(), [
          "access",
          "everyone",
          "people",
          "ownerId",
          "publicLinkMode",
          "rotatePublicLink",
        ]),
      );
      // Someone may give away or close off what they could see themselves.
      return ok(tree.people(userId, id).catch(() => ({ ok: true })));

    case "POST /:id/request":
      return ok(tree.request(userId, id, (await readBody()).message));

    case "GET /:id/content": {
      const { file, version, size, pieces } = await content.send(
        userId,
        id,
        query.get("version"),
      );
      if (!pieces)
        return ok({
          doc: JSON.parse(version.doc),
          blame: JSON.parse(version.blame ?? "null"),
        });
      return {
        status: 200,
        file: { name: filename(file), mime: file.mime },
        size,
        pieces,
      };
    }
    case "POST /:id/play": {
      const { versionId } = await readBody();
      const ticket = await files.playing.ticket(userId, id, versionId);
      return ok({ path: `${PLAY}${ticket}` });
    }
    case "PUT /:id/content": {
      const rev = query.get("rev");
      return ok({
        file: await content.save(userId, id, await readBytes(MAX_BYTES), {
          rev: rev === null ? null : Number(rev),
          kind: query.get("kind") === "upload" ? "upload" : "edit",
        }),
      });
    }
    case "POST /:id/repoint":
      return ok(content.repointPage(userId, id, (await readBody()).ids));
    case "POST /:id/convert":
      return made(content.convert(userId, id, await readBytes(MAX_BYTES)));
    case "GET /:id/markdown": {
      const { file } = await lookup.open(userId, id);
      const markdown =
        file.kind === "database"
          ? files.databases.markdown(userId, file.id)
          : pages.markdown(file.id);
      return ok({ markdown: await markdown });
    }

    case "POST /:id/suggest": {
      const body = await readBody();
      // Refused before the answer starts, which has no way to say so later.
      await lookup.open(userId, id, "commenter");
      return {
        status: 200,
        stream: (write) => files.chats.suggest(userId, id, body, write),
      };
    }

    case "GET /:id/links":
      return ok({ pages: await files.links.to(userId, id) });

    case "GET /:id/history":
      return ok(history.list(userId, id));
    case "PATCH /:id/history/:sub":
      return ok(history.name(userId, id, sub, (await readBody()).name));
    case "POST /:id/history/:sub/restore":
      return ok(content.restore(userId, id, sub));

    case "POST /:id/sync":
      return ok(
        pages.sync(
          userId,
          id,
          pick(await readBody(), ["clientId", "known", "update", "format"]),
        ),
      );
    case "POST /:id/presence": {
      const { file } = await lookup.open(userId, id);
      return ok({
        others: presence.here(
          userId,
          file.id,
          pick(await readBody(), ["clientId", "state", "leaving"]),
        ),
      });
    }

    case "GET /:id/comments":
      return ok({ comments: await comments.list(userId, id) });
    case "POST /:id/comments":
      return ok(
        comments.add(
          userId,
          id,
          pick(await readBody(), ["threadId", "text", "anchor", "key"]),
        ),
      );
    case "PATCH /:id/comments/:sub":
      return ok(
        comments.update(
          userId,
          id,
          sub,
          pick(await readBody(), ["text", "resolved"]),
        ),
      );
    case "DELETE /:id/comments/:sub":
      return ok(comments.remove(userId, id, sub));
    default:
      throw new FileError("Not found", 404);
  }
}
