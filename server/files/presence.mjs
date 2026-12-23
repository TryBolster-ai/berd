import { FileError } from "./errors.mjs";

/* A browser says it is there every 20 seconds. One that closes without saying so
   is gone after this. */
const GONE_MS = 50_000;
const MAX_STATE = 8_000;

/**
 * Who has a file open right now, kept in memory. HQ runs as one server, which the
 * live events already rely on. After a restart, browsers show up again by
 * themselves.
 */
export function createPresence({
  broadcast,
  clock = Date.now,
  onGone = () => {},
}) {
  const open = new Map();

  const forget = (fileId, here, id) => {
    if (here.delete(id)) onGone(fileId, id);
  };

  const at = (fileId) => {
    const here = open.get(fileId) ?? new Map();
    for (const [id, c] of here)
      if (clock() - c.at > GONE_MS) forget(fileId, here, id);
    if (here.size === 0) open.delete(fileId);
    return here;
  };

  const presence = {
    /** Sends something only to people who have the file open. */
    tell(fileId, event, data) {
      const users = new Set([...at(fileId).values()].map((c) => c.userId));
      if (users.size > 0)
        broadcast(event, { fileId, ...data }, (userId) => users.has(userId));
    },

    /** Everyone else with the file open. `state` is where they are in it, in a
        form only the editors understand. */
    here(userId, fileId, { clientId, state = null, leaving = false }) {
      const id = String(clientId ?? "").slice(0, 80);
      if (!id) throw new FileError("The browser did not say which tab it is");
      const text = state === null ? null : String(state);
      if (text && text.length > MAX_STATE)
        throw new FileError("That is too much to show others");
      const others = at(fileId);
      // Another person cannot speak for this tab.
      if (others.has(id) && others.get(id).userId !== userId)
        throw new FileError("That tab belongs to someone else", 403);
      if (leaving) forget(fileId, others, id);
      else {
        others.set(id, { userId, state: text, at: clock() });
        open.set(fileId, others);
      }
      presence.tell(fileId, "file_presence", {
        clientId: id,
        userId,
        state: text,
        leaving,
      });
      return [...at(fileId)]
        .filter(([other]) => other !== id)
        .map(([other, c]) => ({
          clientId: other,
          userId: c.userId,
          state: c.state,
        }));
    },

    /** A tab that just loaded the file gets every change from then on, also when it
        has not said that it is there yet. */
    expect(userId, fileId, clientId) {
      const others = at(fileId);
      if (others.has(clientId)) return;
      others.set(clientId, { userId, state: null, at: clock() });
      open.set(fileId, others);
    },

    /** Someone was removed, so their tabs are closed for them, and the others see them
        leave. Asking who may see a file is not enough: it can be their own. */
    forgetPerson(userId) {
      for (const [fileId, here] of [...open])
        for (const [clientId, c] of [...here])
          if (c.userId === userId)
            presence.here(userId, fileId, { clientId, leaving: true });
    },

    has: (fileId, clientId) => at(fileId).has(clientId),

    /** Shuts out people who may no longer see what they have open. */
    async recheck(lookup) {
      for (const fileId of [...open.keys()]) {
        const parents = await lookup.withParents(fileId);
        const canSee = parents.length
          ? (await lookup.accessTo(parents)).canSee(fileId)
          : () => false;
        const here = at(fileId);
        for (const [id, c] of here)
          if (!canSee(c.userId)) forget(fileId, here, id);
      }
    },
  };
  return presence;
}
