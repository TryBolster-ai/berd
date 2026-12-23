/** `/api/v1/files/:id/live`: an office file several people have open. Returns null for
    anything else. */
export async function handleLiveRoute({
  method,
  userId,
  id,
  sub,
  query,
  readBody,
  readBytes,
  files: { live, content },
}) {
  const at = {
    session: query.get("session"),
    clientId: query.get("clientId"),
    name: query.get("name"),
    seq: Number(query.get("seq")),
  };
  switch (`${method} ${sub}`) {
    case "POST ":
      return live.open(userId, id, await readBody());
    case "POST send":
      return live.send(userId, id, await readBody());
    case "POST may-write":
      return live.mayWrite(userId, id, await readBody());
    case "POST still-writing":
      return done(live.stillWriting(userId, id, await readBody()));
    case "POST done-writing":
      return done(live.doneWriting(userId, id, await readBody()));
    case "GET base":
      return live.readBase(userId, id, at);
    case "PUT base":
      return live.putBase(userId, id, at, await readBytes());
    case "GET media":
      return live.readMedia(userId, id, at);
    case "PUT media":
      return done(live.putMedia(userId, id, at, await readBytes()));
    case "PUT file":
      return done(content.saveLive(userId, id, await readBytes(), at));
    default:
      return null;
  }
}

const done = async (work) => {
  await work;
  return { ok: true };
};
