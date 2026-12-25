import { isDatabaseTrouble } from "../db/errors.mjs";

/** An error whose message is for the person. */
export class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/* What a connection says about itself when its app has nothing special to say. */
const ORDINARY = {
  createdAt: null,
  createdBy: null,
  usedAt: null,
  fixed: false,
  status: "on",
  note: null,
  addresses: [],
};

/**
 * Everything outside HQ that HQ can be connected to, in one format.
 *
 * Tools used to be connected in five places, each its own way: GitHub under
 * Integrations, AI accounts as a raw key in the vault, Bolster's server inside a
 * product. Whoever needed one had to know which. Now each part of HQ describes its
 * apps here, and the Apps page, the page that needs one and Settings all show the same
 * thing and connect it the same way.
 *
 * Mods are left out on purpose. A key of a mod goes to one web address only and belongs to
 * its draft or its live version, so it is entered with the mod, in Settings. Their list
 * says which keys are still missing.
 *
 * An app is
 *   id, name, description
 *   form              what to fill in: { fields, secret, webhookSecret }. A `secret` of
 *                     null means that HQ makes one itself, or that there is none
 *   many              it can be connected more than once, such as two GitHub accounts
 *   settings          the page in Settings that connects it, for the few that need more
 *                     than a form. Those have only this, and `connections`
 *   connections()     its connections, as in ORDINARY with an `id` and a `name`:
 *                       usedAt     when something last came in, where that is known
 *                       fixed      set where the server was started, so HQ cannot change it
 *                       status     "on", "waiting" for its first use, or "broken"
 *                       note       what is wrong with it, or what it waits for
 *                       addresses  where the app sends things to: { name, path, help, example }
 *   connect(userId, input)              { id, secret, secretName }. `secret` is one that
 *                                       HQ made. It is given here once and never again
 *   change(userId, connectionId, input) puts in another secret. What uses it goes on
 *   disconnect(userId, connectionId)
 *
 * Only an admin connects and disconnects: what is connected works for the whole
 * company, and with the company's money and code. Everybody sees what is connected,
 * because the pages say so. Any signed-in person used to be able to do both.
 */
export function createApps({ apps, may, broadcast }) {
  const find = (id) => {
    const app = apps.find((a) => a.id === id);
    if (!app) throw new AppError("HQ does not know that app", 404);
    return app;
  };
  /** The app, for an admin to change. */
  const mine = async (userId, id) => {
    const app = find(id);
    if (!(await may(userId, "admin")))
      throw new AppError("Only an admin can connect apps", 403);
    if (app.settings) throw new AppError(`${app.name} is set up in Settings`);
    return app;
  };
  /**
   * The connections of an app, also when it cannot say what they are. The reason is a
   * saved key that cannot be read, such as after a database was restored next to another
   * vault key, and putting the key in again repairs it.
   *
   * One such app used to take the whole list with it: Apps was empty for everybody, no
   * page said what it was missing, and nothing said which key it was.
   *
   * A database that is away for a moment is no such reason. The whole list fails then, and
   * every open HQ keeps the one it has, instead of asking for a key that is fine.
   */
  const connectionsOf = async (app) => {
    try {
      return await app.connections();
    } catch (err) {
      if (isDatabaseTrouble(err)) throw err;
      console.error(`[apps] ${app.id}:`, err.message);
      return [
        {
          id: "unreadable",
          name: app.name,
          status: "broken",
          note: "HQ cannot read its saved key. Put it in again.",
        },
      ];
    }
  };
  /** Pages that wait for the app go on without a reload. */
  const changed = () => broadcast("apps_changed", {});

  return {
    ids: apps.map((a) => a.id),
    mayConnect: (userId) => may(userId, "admin"),
    /** For what is connected somewhere else, such as on a page in Settings. */
    changed,

    async list({ userId, origin }) {
      const isAdmin = await may(userId, "admin");
      return Promise.all(
        apps.map(async (app) => ({
          id: app.id,
          name: app.name,
          description: app.description,
          form: app.form ?? null,
          many: app.many ?? false,
          settings: app.settings ?? null,
          connections: (await connectionsOf(app)).map((c) => ({
            ...ORDINARY,
            ...c,
            // For a tool that cannot sign what it sends, the address is the secret.
            addresses: (isAdmin ? (c.addresses ?? []) : []).map(
              ({ path, ...address }) => ({
                ...address,
                url: `${origin}${path}`,
              }),
            ),
          })),
        })),
      );
    },

    async connect(userId, appId, input) {
      const app = await mine(userId, appId);
      const made = await app.connect(userId, input ?? {});
      changed();
      return made;
    },

    async change(userId, appId, connectionId, input) {
      const app = await mine(userId, appId);
      await app.change(userId, connectionId, input ?? {});
      changed();
    },

    async disconnect(userId, appId, connectionId) {
      const app = await mine(userId, appId);
      await app.disconnect(userId, connectionId);
      changed();
    },
  };
}
