import { idsIn, objectsIn } from "../bodies.mjs";
import { FileError } from "../errors.mjs";
import { createOnce } from "./once.mjs";

/* Asking for one file after the other is slower than asking for all from here on. */
const MANY = 20;

const once = createOnce();

/**
 * Everything under /api/v1/files/:id/database. Answers with the files that changed, so
 * that the browser shows them without asking again. New rows come in the order in
 * which they were asked for.
 */
export async function handleDatabaseRoute({
  method,
  userId,
  id,
  sub,
  readBody,
  databases,
  tree,
}) {
  const files = async (ids) => {
    if (ids.length <= MANY)
      return { files: await Promise.all(ids.map((f) => tree.get(userId, f))) };
    const all = new Map((await tree.list(userId)).map((f) => [f.id, f]));
    return { files: ids.map((f) => all.get(f)).filter(Boolean) };
  };
  const body = await readBody();
  const key = body.key && `${userId}:${body.key}`;
  switch (`${method} ${sub}`) {
    case "POST ": {
      const done = await databases.changeStructure(userId, id, body.changes);
      return { ...(await files(done.databases)), leftOut: done.leftOut };
    }
    case "POST rows":
      return files(
        await once(key, () =>
          databases.addRows(userId, id, {
            list: body.rows,
            template: body.template,
            asTemplate: body.asTemplate === true,
            today: body.today,
            key,
          }),
        ),
      );
    case "PATCH rows":
      return files(
        await databases.changeRows(userId, id, objectsIn(body.rows)),
      );
    case "POST duplicate":
      return files(
        await once(key, () =>
          databases.duplicateRows(userId, id, idsIn(body.ids), key),
        ),
      );
    case "POST trash":
      await databases.trashRows(
        userId,
        id,
        idsIn(body.ids),
        body.back === true,
      );
      return { ok: true };
    // What would change if everything went back to before an entry of the history.
    case "POST before":
      return databases.lookBack(userId, id, body.eventId);
    case "POST back":
      return once(key, () => databases.putBack(userId, id, body));
    default:
      throw new FileError("Not found", 404);
  }
}
